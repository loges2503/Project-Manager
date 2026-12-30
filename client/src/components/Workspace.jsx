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

const TASKS_PAGE_SIZE = 10;

const EMPTY_PAGINATION = {
  page: 1,
  limit: TASKS_PAGE_SIZE,
  total: 0,
  totalPages: 0,
  hasNextPage: false,
  hasPrevPage: false,
};

const STATUS_TABS = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
  { value: '', label: 'All tasks' },
];

function getDefaultFiltersForProject(project) {
  if (!project) return EMPTY_FILTERS;
  // Members see "To do" tasks first; owners start on "All tasks"
  return {
    ...EMPTY_FILTERS,
    status: project.isOwner ? '' : 'todo',
  };
}

export function Workspace({ onActiveProjectChange, refreshKey = 0 }) {
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState('');

  const [tasks, setTasks] = useState([]);
  const [pagination, setPagination] = useState(EMPTY_PAGINATION);
  const [page, setPage] = useState(1);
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

  useEffect(() => {
    if (!onActiveProjectChange) return;
    if (selectedProject) {
      onActiveProjectChange({ id: selectedProject.id, name: selectedProject.name });
    } else {
      onActiveProjectChange(null);
    }
  }, [selectedProject, onActiveProjectChange]);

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
        const initialProject = data.projects[0] || null;
        setSelectedProjectId((currentId) => {
          const match = currentId && data.projects.find((p) => p.id === currentId);
          const chosen = match || initialProject;
          if (chosen) {
            setFilters(getDefaultFiltersForProject(chosen));
          }
          return chosen?.id || '';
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

  const loadTasks = useCallback(async (projectId, activeFilters, targetPage = 1) => {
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
        page: targetPage,
        limit: TASKS_PAGE_SIZE,
      });
      setTasks(data.tasks);
      setPagination(
        data.pagination || {
          page: targetPage,
          limit: TASKS_PAGE_SIZE,
          total: data.tasks.length,
          totalPages: data.tasks.length > 0 ? 1 : 0,
          hasNextPage: false,
          hasPrevPage: false,
        }
      );
    } catch (err) {
      setTasksError(err.message || 'Could not load tasks.');
    } finally {
      setLoadingTasks(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedProjectId) return;
    const timer = setTimeout(() => {
      loadTasks(selectedProjectId, filters, page);
    }, filters.q ? 200 : 0);

    return () => clearTimeout(timer);
  }, [selectedProjectId, filters, page, loadTasks, refreshKey]);

  function updateFilters(updater) {
    setPage(1);
    setFilters(updater);
  }

  function handleSelectProject(projectId) {
    const nextProject = projects.find((project) => project.id === projectId) || null;
    setSelectedProjectId(projectId);
    setTasks([]);
    setPagination(EMPTY_PAGINATION);
    setPage(1);
    setFilters(getDefaultFiltersForProject(nextProject));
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
    loadTasks(updatedProject.id, filters, page);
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
      const targetPage = editingTask ? page : 1;
      if (!editingTask && page !== 1) {
        setPage(1);
      } else {
        await loadTasks(selectedProject.id, filters, targetPage);
      }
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

            <div className="status-tabs-bar" role="tablist" aria-label="Task status view">
              {STATUS_TABS.map((tab) => {
                const active = filters.status === tab.value;
                return (
                  <button
                    key={tab.value || 'all'}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`status-tab ${active ? 'active' : ''}`}
                    onClick={() => updateFilters((prev) => ({ ...prev, status: tab.value }))}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {!selectedProject.isOwner && filters.status === 'todo' && (
              <div className="banner-note banner-tight">
                Showing <strong>To do</strong> tasks first. Switch to <strong>All tasks</strong>{' '}
                (or another tab) anytime to check and verify the rest.
              </div>
            )}

            <div className="filter-bar filter-bar-compact" aria-label="Search and filter tasks">
              <input
                type="search"
                className="input filter-search"
                placeholder="Search title or description..."
                aria-label="Search tasks"
                value={filters.q}
                onChange={(e) => updateFilters((prev) => ({ ...prev, q: e.target.value }))}
              />

              <select
                className="input"
                aria-label="Filter by priority"
                value={filters.priority}
                onChange={(e) => updateFilters((prev) => ({ ...prev, priority: e.target.value }))}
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
                onChange={(e) => updateFilters((prev) => ({ ...prev, assigneeId: e.target.value }))}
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
                  onClick={() => updateFilters(EMPTY_FILTERS)}
                >
                  Show all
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
              onClearFilters={() => updateFilters(EMPTY_FILTERS)}
            />

            {!loadingTasks && !tasksError && pagination.totalPages > 1 && (
              <nav className="pagination-bar" aria-label="Task list pagination">
                <span className="muted-small">
                  Showing {(pagination.page - 1) * pagination.limit + 1}–
                  {Math.min(pagination.page * pagination.limit, pagination.total)} of{' '}
                  {pagination.total} tasks
                </span>
                <div className="pagination-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={!pagination.hasPrevPage}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  >
                    Previous
                  </button>
                  <span className="pagination-page">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={!pagination.hasNextPage}
                    onClick={() => setPage((prev) => prev + 1)}
                  >
                    Next
                  </button>
                </div>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
