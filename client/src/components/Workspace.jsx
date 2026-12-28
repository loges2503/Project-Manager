import { useCallback, useEffect, useState } from 'react';
import { listProjects } from '../api/projects.js';
import { createTask, listTasks, updateTask } from '../api/tasks.js';
import { MembersPanel } from './MembersPanel.jsx';
import { ProjectSidebar } from './ProjectSidebar.jsx';
import { TaskForm } from './TaskForm.jsx';
import { TaskList } from './TaskList.jsx';

const EMPTY_FILTERS = {
  q: '',
  status: '',
  priority: '',
  assigneeId: '',
};

export function Workspace() {
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState('');

  const [tasks, setTasks] = useState([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [tasksError, setTasksError] = useState('');

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showMembers, setShowMembers] = useState(false);
  const [taskFormOpen, setTaskFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [savingTask, setSavingTask] = useState(false);
  const [taskFormError, setTaskFormError] = useState('');
  const [updatingTaskId, setUpdatingTaskId] = useState('');

  const selectedProject = projects.find((project) => project.id === selectedProjectId) || null;

  const hasActiveFilters = Boolean(
    filters.q.trim() || filters.status || filters.priority || filters.assigneeId
  );

  useEffect(() => {
    let active = true;

    async function fetchInitialProjects() {
      try {
        const data = await listProjects();
        if (!active) return;
        setProjects(data.projects);
        setSelectedProjectId((currentId) => {
          if (currentId && data.projects.some((p) => p.id === currentId)) {
            return currentId;
          }
          return data.projects[0]?.id || '';
        });
      } catch (err) {
        if (active) {
          setProjectsError(err.message || 'Could not load projects.');
        }
      } finally {
        if (active) {
          setLoadingProjects(false);
        }
      }
    }

    fetchInitialProjects();
    return () => {
      active = false;
    };
  }, []);

  const loadTasks = useCallback(async (projectId, activeFilters) => {
    if (!projectId) return;

    setLoadingTasks(true);
    setTasksError('');
    try {
      const data = await listTasks({
        projectId,
        q: activeFilters.q,
        status: activeFilters.status,
        priority: activeFilters.priority,
        assigneeId: activeFilters.assigneeId,
      });
      setTasks(data.tasks);
    } catch (err) {
      setTasksError(err.message || 'Could not load tasks.');
    } finally {
      setLoadingTasks(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedProjectId) return;
    const timer = setTimeout(() => {
      loadTasks(selectedProjectId, filters);
    }, filters.q ? 200 : 0);

    return () => clearTimeout(timer);
  }, [selectedProjectId, filters, loadTasks]);

  function handleSelectProject(projectId) {
    setSelectedProjectId(projectId);
    setTasks([]);
    setFilters(EMPTY_FILTERS);
    setShowMembers(false);
    setTaskFormOpen(false);
    setEditingTask(null);
    setTaskFormError('');
  }

  function handleProjectCreated(project) {
    setProjects((prev) => [project, ...prev]);
    handleSelectProject(project.id);
  }

  function handleProjectUpdated(updatedProject) {
    setProjects((prev) =>
      prev.map((project) => (project.id === updatedProject.id ? updatedProject : project))
    );
    // Refresh tasks in case a removed member was unassigned from any task
    loadTasks(updatedProject.id, filters);
  }

  function openNewTaskForm() {
    setEditingTask(null);
    setTaskFormError('');
    setTaskFormOpen(true);
  }

  function openEditTaskForm(task) {
    setEditingTask(task);
    setTaskFormError('');
    setTaskFormOpen(true);
  }

  function closeTaskForm() {
    setTaskFormOpen(false);
    setEditingTask(null);
    setTaskFormError('');
  }

  async function handleSaveTask(payload) {
    if (!selectedProject) return;
    setSavingTask(true);
    setTaskFormError('');
    try {
      if (editingTask) {
        await updateTask(editingTask.id, payload);
      } else {
        await createTask({ ...payload, projectId: selectedProject.id });
      }
      closeTaskForm();
      await loadTasks(selectedProject.id, filters);
    } catch (err) {
      setTaskFormError(err.message || 'Could not save task.');
    } finally {
      setSavingTask(false);
    }
  }

  async function handleQuickStatusChange(task, nextStatus) {
    if (task.status === nextStatus) return;
    setUpdatingTaskId(task.id);
    setTasksError('');
    try {
      const data = await updateTask(task.id, { status: nextStatus });
      setTasks((prev) => prev.map((item) => (item.id === task.id ? data.task : item)));
    } catch (err) {
      setTasksError(err.message || 'Could not update task status.');
    } finally {
      setUpdatingTaskId('');
    }
  }

  return (
    <div className="workspace-grid">
      <ProjectSidebar
        projects={projects}
        selectedProjectId={selectedProjectId}
        loading={loadingProjects}
        error={projectsError}
        onSelect={handleSelectProject}
        onProjectCreated={handleProjectCreated}
      />

      <section className="planner-card workspace-main">
        {!selectedProject ? (
          <div className="empty-state empty-state-large">
            <h2>Select or create a project</h2>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              Once you create a project on the left, you can invite members by email and
              manage tasks here.
            </p>
          </div>
        ) : (
          <>
            <div className="planner-card-header project-header">
              <div>
                <p className="planner-eyebrow">
                  {selectedProject.isOwner ? 'Project Owner' : 'Project Member'}
                </p>
                <h1>{selectedProject.name}</h1>
                {selectedProject.description && (
                  <p className="muted-text" style={{ marginBottom: 0 }}>
                    {selectedProject.description}
                  </p>
                )}
              </div>

              <div className="header-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowMembers((prev) => !prev)}
                >
                  {showMembers ? 'Hide members' : `Members (${selectedProject.memberCount})`}
                </button>
                <button type="button" className="btn" onClick={openNewTaskForm}>
                  New task
                </button>
              </div>
            </div>

            {showMembers && (
              <MembersPanel
                project={selectedProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {taskFormOpen && (
              <TaskForm
                key={editingTask ? editingTask.id : `new-${selectedProject.id}`}
                project={selectedProject}
                editingTask={editingTask}
                onSave={handleSaveTask}
                onCancel={closeTaskForm}
                saving={savingTask}
                error={taskFormError}
              />
            )}

            <div className="filter-bar" aria-label="Search and filter tasks">
              <input
                type="search"
                className="input filter-search"
                placeholder="Search title or description..."
                aria-label="Search tasks"
                value={filters.q}
                onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
              />

              <select
                className="input"
                aria-label="Filter by status"
                value={filters.status}
                onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
              >
                <option value="">All statuses</option>
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
              </select>

              <select
                className="input"
                aria-label="Filter by priority"
                value={filters.priority}
                onChange={(e) => setFilters((prev) => ({ ...prev, priority: e.target.value }))}
              >
                <option value="">All priorities</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <select
                className="input"
                aria-label="Filter by assignee"
                value={filters.assigneeId}
                onChange={(e) => setFilters((prev) => ({ ...prev, assigneeId: e.target.value }))}
              >
                <option value="">All assignees</option>
                <option value="unassigned">Unassigned</option>
                {selectedProject.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setFilters(EMPTY_FILTERS)}
                >
                  Clear
                </button>
              )}
            </div>

            <TaskList
              tasks={tasks}
              loading={loadingTasks}
              error={tasksError}
              hasActiveFilters={hasActiveFilters}
              updatingTaskId={updatingTaskId}
              onEdit={openEditTaskForm}
              onQuickStatusChange={handleQuickStatusChange}
              onClearFilters={() => setFilters(EMPTY_FILTERS)}
            />
          </>
        )}
      </section>
    </div>
  );
}
