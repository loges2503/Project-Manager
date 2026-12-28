import express from 'express';
import { Project, serializeProject, serializeUserSummary } from '../models/Project.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';
import { formatZodError } from '../validators/auth.js';
import {
  addMemberSchema,
  createProjectSchema,
  isValidObjectId,
} from '../validators/projectTask.js';

const router = express.Router();

// Every project route requires a valid JWT
router.use(requireAuth);

function isUserMember(project, userId) {
  const idStr = userId.toString();
  return project.members.some((member) => {
    const memberId = member?._id ? member._id.toString() : member.toString();
    return memberId === idStr;
  });
}

function isUserOwner(project, userId) {
  const ownerId = project.owner?._id ? project.owner._id.toString() : project.owner.toString();
  return ownerId === userId.toString();
}

// Helper reused across routes to load a project and check membership
export async function loadProjectForMember(projectId, userId) {
  if (!isValidObjectId(projectId)) {
    return { error: 'Invalid project ID.', status: 400 };
  }

  const project = await Project.findById(projectId)
    .populate('owner', 'name email')
    .populate('members', 'name email');

  if (!project) {
    return { error: 'Project not found.', status: 404 };
  }

  if (!isUserMember(project, userId)) {
    return { error: 'You do not have access to this project.', status: 403 };
  }

  return { project };
}

// GET /api/projects - list only projects the logged-in user belongs to
router.get('/', async (req, res) => {
  const projects = await Project.find({ members: req.user._id })
    .populate('owner', 'name email')
    .populate('members', 'name email')
    .sort({ createdAt: -1 });

  return res.json({
    projects: projects.map((project) => serializeProject(project, req.user._id)),
  });
});

// POST /api/projects - create a project (creator is owner + first member)
router.post('/', async (req, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const project = await Project.create({
    name: parsed.data.name,
    description: parsed.data.description,
    owner: req.user._id,
    members: [req.user._id],
  });

  await project.populate([
    { path: 'owner', select: 'name email' },
    { path: 'members', select: 'name email' },
  ]);

  return res.status(201).json({
    project: serializeProject(project, req.user._id),
  });
});

// GET /api/projects/:projectId - get a single project (members only)
router.get('/:projectId', async (req, res) => {
  const result = await loadProjectForMember(req.params.projectId, req.user._id);
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  return res.json({
    project: serializeProject(result.project, req.user._id),
  });
});

// GET /api/projects/:projectId/members - list project members (members only)
router.get('/:projectId/members', async (req, res) => {
  const result = await loadProjectForMember(req.params.projectId, req.user._id);
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  const ownerId = result.project.owner._id.toString();
  const members = result.project.members.map((member) => ({
    ...serializeUserSummary(member),
    role: member._id.toString() === ownerId ? 'owner' : 'member',
  }));

  return res.json({
    projectId: result.project._id.toString(),
    projectName: result.project.name,
    members,
  });
});

// POST /api/projects/:projectId/members - add member by email (owner only)
router.post('/:projectId/members', async (req, res) => {
  const result = await loadProjectForMember(req.params.projectId, req.user._id);
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  if (!isUserOwner(result.project, req.user._id)) {
    return res.status(403).json({ error: 'Only the project owner can add members.' });
  }

  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const userToAdd = await User.findOne({ email: parsed.data.email }).select('name email');
  if (!userToAdd) {
    return res.status(404).json({
      error: 'No registered user found with that email. Ask them to sign up first.',
    });
  }

  if (isUserMember(result.project, userToAdd._id)) {
    return res.status(409).json({ error: 'This user is already a member of the project.' });
  }

  result.project.members.push(userToAdd._id);
  await result.project.save();
  await result.project.populate([
    { path: 'owner', select: 'name email' },
    { path: 'members', select: 'name email' },
  ]);

  return res.status(201).json({
    project: serializeProject(result.project, req.user._id),
    addedMember: serializeUserSummary(userToAdd),
  });
});

// DELETE /api/projects/:projectId/members/:memberId - remove member (owner only)
router.delete('/:projectId/members/:memberId', async (req, res) => {
  const result = await loadProjectForMember(req.params.projectId, req.user._id);
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  if (!isUserOwner(result.project, req.user._id)) {
    return res.status(403).json({ error: 'Only the project owner can remove members.' });
  }

  const { memberId } = req.params;
  if (!isValidObjectId(memberId)) {
    return res.status(400).json({ error: 'Invalid member ID.' });
  }

  if (isUserOwner(result.project, memberId)) {
    return res.status(400).json({ error: 'The project owner cannot be removed from the project.' });
  }

  if (!isUserMember(result.project, memberId)) {
    return res.status(404).json({ error: 'User is not a member of this project.' });
  }

  result.project.members = result.project.members.filter(
    (member) => member._id.toString() !== memberId
  );
  await result.project.save();

  // Clear this user as assignee on tasks in this project so no non-member stays assigned
  await Task.updateMany(
    { project: result.project._id, assignee: memberId },
    { $set: { assignee: null } }
  );

  await result.project.populate([
    { path: 'owner', select: 'name email' },
    { path: 'members', select: 'name email' },
  ]);

  return res.json({
    project: serializeProject(result.project, req.user._id),
  });
});

export default router;
