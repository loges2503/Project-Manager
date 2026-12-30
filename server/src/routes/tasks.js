import express from 'express';
import { Project } from '../models/Project.js';
import { Task, TASK_PRIORITIES, TASK_STATUSES, serializeTask } from '../models/Task.js';
import { requireAuth } from '../middleware/auth.js';
import { formatZodError } from '../validators/auth.js';
import {
  createTaskSchema,
  isValidObjectId,
  updateTaskSchema,
} from '../validators/projectTask.js';
import { loadProjectForMember } from './projects.js';

const router = express.Router();

// Every task route requires a valid JWT
router.use(requireAuth);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function projectHasMember(project, userId) {
  const idStr = userId.toString();
  return project.members.some((member) => {
    const memberId = member?._id ? member._id.toString() : member.toString();
    return memberId === idStr;
  });
}

function populateTaskQuery(query) {
  return query
    .populate('project', 'name')
    .populate('assignee', 'name email')
    .populate('createdBy', 'name email');
}

function formatDueDate(value) {
  if (!value) return null;
  return new Date(value).toISOString().slice(0, 10);
}

// GET /api/tasks - search, filter & paginate tasks across projects the user belongs to
router.get('/', async (req, res) => {
  const { projectId, q, status, priority, assigneeId, dueBefore, dueAfter, page, limit } =
    req.query;

  // Parse and validate pagination parameters
  const DEFAULT_LIMIT = 20;
  const MAX_LIMIT = 100;

  let pageNum = 1;
  if (page !== undefined && String(page).trim() !== '') {
    const parsedPage = Number(page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
      return res.status(400).json({ error: 'page must be a positive integer.' });
    }
    pageNum = parsedPage;
  }

  let limitNum = DEFAULT_LIMIT;
  if (limit !== undefined && String(limit).trim() !== '') {
    const parsedLimit = Number(limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return res.status(400).json({ error: 'limit must be a positive integer.' });
    }
    limitNum = Math.min(parsedLimit, MAX_LIMIT);
  }

  const filter = {};

  if (typeof projectId === 'string' && projectId.trim()) {
    const projectCheck = await loadProjectForMember(projectId.trim(), req.user._id);
    if (projectCheck.error) {
      return res.status(projectCheck.status).json({ error: projectCheck.error });
    }
    filter.project = projectCheck.project._id;
  } else {
    // Only search inside projects the current user belongs to
    const myProjects = await Project.find({ members: req.user._id }).select('_id');
    const projectIds = myProjects.map((project) => project._id);
    if (projectIds.length === 0) {
      return res.json({
        tasks: [],
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPrevPage: false,
        },
      });
    }
    filter.project = { $in: projectIds };
  }

  if (typeof status === 'string' && status.trim()) {
    if (!TASK_STATUSES.includes(status.trim())) {
      return res.status(400).json({ error: 'Invalid status filter.' });
    }
    filter.status = status.trim();
  }

  if (typeof priority === 'string' && priority.trim()) {
    if (!TASK_PRIORITIES.includes(priority.trim())) {
      return res.status(400).json({ error: 'Invalid priority filter.' });
    }
    filter.priority = priority.trim();
  }

  if (typeof assigneeId === 'string' && assigneeId.trim()) {
    if (assigneeId.trim() === 'unassigned') {
      filter.assignee = null;
    } else if (isValidObjectId(assigneeId.trim())) {
      filter.assignee = assigneeId.trim();
    } else {
      return res.status(400).json({ error: 'Invalid assignee filter.' });
    }
  }

  if (typeof q === 'string' && q.trim()) {
    const safePattern = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [{ title: safePattern }, { description: safePattern }];
  }

  if ((typeof dueBefore === 'string' && dueBefore.trim()) || (typeof dueAfter === 'string' && dueAfter.trim())) {
    filter.dueDate = {};
    if (typeof dueAfter === 'string' && dueAfter.trim()) {
      const afterDate = new Date(dueAfter.length === 10 ? `${dueAfter}T00:00:00.000Z` : dueAfter);
      if (Number.isNaN(afterDate.getTime())) {
        return res.status(400).json({ error: 'Invalid dueAfter date.' });
      }
      filter.dueDate.$gte = afterDate;
    }
    if (typeof dueBefore === 'string' && dueBefore.trim()) {
      const beforeDate = new Date(dueBefore.length === 10 ? `${dueBefore}T23:59:59.999Z` : dueBefore);
      if (Number.isNaN(beforeDate.getTime())) {
        return res.status(400).json({ error: 'Invalid dueBefore date.' });
      }
      filter.dueDate.$lte = beforeDate;
    }
  }

  const skip = (pageNum - 1) * limitNum;
  const [total, tasks] = await Promise.all([
    Task.countDocuments(filter),
    populateTaskQuery(
      Task.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limitNum)
    ),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limitNum);

  return res.json({
    tasks: tasks.map(serializeTask),
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages,
      hasNextPage: totalPages > 0 && pageNum < totalPages,
      hasPrevPage: totalPages > 0 && pageNum > 1,
    },
  });
});

// GET /api/tasks/:taskId - get one task (members of its project only)
router.get('/:taskId', async (req, res) => {
  const { taskId } = req.params;
  if (!isValidObjectId(taskId)) {
    return res.status(400).json({ error: 'Invalid task ID.' });
  }

  const task = await populateTaskQuery(Task.findById(taskId));
  if (!task) {
    return res.status(404).json({ error: 'Task not found.' });
  }

  const projectCheck = await loadProjectForMember(task.project._id.toString(), req.user._id);
  if (projectCheck.error) {
    return res.status(projectCheck.status).json({ error: projectCheck.error });
  }

  return res.json({
    task: serializeTask(task),
  });
});

// POST /api/tasks - create a task (any member of the project can create)
router.post('/', async (req, res) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const { projectId, title, description, status, priority, dueDate, assigneeId } = parsed.data;

  const projectCheck = await loadProjectForMember(projectId, req.user._id);
  if (projectCheck.error) {
    return res.status(projectCheck.status).json({ error: projectCheck.error });
  }

  if (assigneeId && !projectHasMember(projectCheck.project, assigneeId)) {
    return res.status(400).json({
      error: 'The assignee must be a member of this project.',
    });
  }

  const task = await Task.create({
    project: projectCheck.project._id,
    title,
    description,
    status,
    priority,
    dueDate: dueDate === undefined ? null : dueDate,
    assignee: assigneeId || null,
    createdBy: req.user._id,
  });

  await task.populate([
    { path: 'project', select: 'name' },
    { path: 'assignee', select: 'name email' },
    { path: 'createdBy', select: 'name email' },
  ]);

  return res.status(201).json({
    task: serializeTask(task),
  });
});

// PATCH /api/tasks/:taskId - update a task (any member of the project can update)
// Also returns a "changes" array with old and new values for the AI chat summary in Step 4.
router.patch('/:taskId', async (req, res) => {
  const { taskId } = req.params;
  if (!isValidObjectId(taskId)) {
    return res.status(400).json({ error: 'Invalid task ID.' });
  }

  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const task = await Task.findById(taskId)
    .populate('project', 'name')
    .populate('assignee', 'name email')
    .populate('createdBy', 'name email');

  if (!task) {
    return res.status(404).json({ error: 'Task not found.' });
  }

  const projectCheck = await loadProjectForMember(task.project._id.toString(), req.user._id);
  if (projectCheck.error) {
    return res.status(projectCheck.status).json({ error: projectCheck.error });
  }

  const updates = parsed.data;
  const changes = [];

  if (updates.title !== undefined && updates.title !== task.title) {
    changes.push({ field: 'title', from: task.title, to: updates.title });
    task.title = updates.title;
  }

  if (updates.description !== undefined && updates.description !== task.description) {
    changes.push({ field: 'description', from: task.description, to: updates.description });
    task.description = updates.description;
  }

  if (updates.status !== undefined && updates.status !== task.status) {
    changes.push({ field: 'status', from: task.status, to: updates.status });
    task.status = updates.status;
  }

  if (updates.priority !== undefined && updates.priority !== task.priority) {
    changes.push({ field: 'priority', from: task.priority, to: updates.priority });
    task.priority = updates.priority;
  }

  if (updates.dueDate !== undefined) {
    const oldDue = formatDueDate(task.dueDate);
    const newDue = formatDueDate(updates.dueDate);
    if (oldDue !== newDue) {
      changes.push({ field: 'dueDate', from: oldDue, to: newDue });
      task.dueDate = updates.dueDate;
    }
  }

  if (updates.assigneeId !== undefined) {
    const oldAssigneeId = task.assignee?._id ? task.assignee._id.toString() : null;
    const oldAssigneeLabel = task.assignee?.name || null;

    if (updates.assigneeId === null) {
      if (oldAssigneeId !== null) {
        changes.push({ field: 'assignee', from: oldAssigneeLabel, to: null });
        task.assignee = null;
      }
    } else {
      const targetMember = projectCheck.project.members.find(
        (member) => member._id.toString() === updates.assigneeId
      );
      if (!targetMember) {
        return res.status(400).json({
          error: 'The assignee must be a member of this project.',
        });
      }
      if (oldAssigneeId !== updates.assigneeId) {
        changes.push({ field: 'assignee', from: oldAssigneeLabel, to: targetMember.name });
        task.assignee = targetMember._id;
      }
    }
  }

  await task.save();
  await task.populate([
    { path: 'project', select: 'name' },
    { path: 'assignee', select: 'name email' },
    { path: 'createdBy', select: 'name email' },
  ]);

  return res.json({
    task: serializeTask(task),
    changes,
  });
});

export default router;
