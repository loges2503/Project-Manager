const STATUS_LABELS = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
};

const PRIORITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export function TaskList({
  tasks,
  loading,
  error,
  hasActiveFilters,
  updatingTaskId,
  onEdit,
  onQuickStatusChange,
  onClearFilters,
}) {
  if (error) {
    return (
      <div className="banner-error" role="alert">
        {error}
      </div>
    );
  }

  if (loading) {
    return <div className="empty-state">Loading tasks...</div>;
  }

  if (tasks.length === 0) {
    return (
      <div className="empty-state">
        {hasActiveFilters ? (
          <>
            No tasks match your current search or filters.{' '}
            <button type="button" className="link-btn" onClick={onClearFilters}>
              Clear filters
            </button>
          </>
        ) : (
          'No tasks in this project yet. Click "New task" to add your first one.'
        )}
      </div>
    );
  }

  return (
    <ul className="task-list">
      {tasks.map((task) => (
        <li key={task.id} className="task-card">
          <div className="task-card-top">
            <div>
              <h3 className="task-title">{task.title}</h3>
              {task.description && <p className="task-description">{task.description}</p>}
            </div>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => onEdit(task)}
            >
              Edit
            </button>
          </div>

          <div className="task-meta-row">
            <div className="task-tags">
              <span className={`tag tag-status-${task.status}`}>
                {STATUS_LABELS[task.status] || task.status}
              </span>
              <span className={`tag tag-priority-${task.priority}`}>
                {PRIORITY_LABELS[task.priority] || task.priority} priority
              </span>
              <span className="task-meta-text">
                Assignee: <strong>{task.assignee ? task.assignee.name : 'Unassigned'}</strong>
              </span>
              <span className="task-meta-text">
                Due: <strong>{task.dueDate || 'No date'}</strong>
              </span>
            </div>

            <label className="quick-status">
              <span className="sr-only">Change status for {task.title}</span>
              <select
                className="input input-compact"
                value={task.status}
                disabled={updatingTaskId === task.id}
                onChange={(e) => onQuickStatusChange(task, e.target.value)}
              >
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
              </select>
            </label>
          </div>
        </li>
      ))}
    </ul>
  );
}
