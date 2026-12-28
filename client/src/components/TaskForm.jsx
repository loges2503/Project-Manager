import { useState } from 'react';

const STATUS_OPTIONS = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

export function TaskForm({ editingTask, project, onSave, onCancel, saving, error }) {
  const [title, setTitle] = useState(editingTask?.title || '');
  const [description, setDescription] = useState(editingTask?.description || '');
  const [status, setStatus] = useState(editingTask?.status || 'todo');
  const [priority, setPriority] = useState(editingTask?.priority || 'medium');
  const [dueDate, setDueDate] = useState(editingTask?.dueDate || '');
  const [assigneeId, setAssigneeId] = useState(editingTask?.assignee?.id || '');
  const [localError, setLocalError] = useState('');

  function handleSubmit(event) {
    event.preventDefault();
    setLocalError('');

    if (!title.trim()) {
      setLocalError('Task title is required.');
      return;
    }

    onSave({
      title: title.trim(),
      description: description.trim(),
      status,
      priority,
      dueDate: dueDate || null,
      assigneeId: assigneeId || null,
    });
  }

  const shownError = localError || error;

  return (
    <form className="inline-box form-stack" onSubmit={handleSubmit} noValidate>
      <div className="panel-header-row" style={{ marginBottom: 0 }}>
        <h3 className="section-subheading">
          {editingTask ? 'Edit task' : 'New task'}
        </h3>
        <button type="button" className="btn-secondary btn-compact" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>

      {shownError && (
        <div className="banner-error banner-tight" role="alert">
          {shownError}
        </div>
      )}

      <div className="field">
        <label htmlFor="task-title">Title</label>
        <input
          id="task-title"
          className="input"
          type="text"
          placeholder="e.g. Write launch checklist"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={saving}
          required
        />
      </div>

      <div className="field">
        <label htmlFor="task-description">Description (optional)</label>
        <textarea
          id="task-description"
          className="input textarea-sm"
          rows={3}
          placeholder="Add any helpful notes or links"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={saving}
        />
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="task-status">Status</label>
          <select
            id="task-status"
            className="input"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            disabled={saving}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="task-priority">Priority</label>
          <select
            id="task-priority"
            className="input"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            disabled={saving}
          >
            {PRIORITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="task-due">Due date (optional)</label>
          <input
            id="task-due"
            className="input"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            disabled={saving}
          />
        </div>

        <div className="field">
          <label htmlFor="task-assignee">Assignee</label>
          <select
            id="task-assignee"
            className="input"
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            disabled={saving}
          >
            <option value="">Unassigned</option>
            {project.members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-actions-row">
        <button type="submit" className="btn" disabled={saving}>
          {saving ? 'Saving...' : editingTask ? 'Save changes' : 'Add task'}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}
