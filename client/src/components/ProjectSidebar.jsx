import { useState } from 'react';
import { createProject } from '../api/projects.js';

export function ProjectSidebar({
  projects,
  selectedProjectId,
  loading,
  error,
  onSelect,
  onProjectCreated,
}) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  async function handleCreate(event) {
    event.preventDefault();
    setFormError('');

    if (name.trim().length < 2) {
      setFormError('Project name must be at least 2 characters.');
      return;
    }

    setCreating(true);
    try {
      const data = await createProject({
        name: name.trim(),
        description: description.trim(),
      });
      setName('');
      setDescription('');
      setShowForm(false);
      onProjectCreated(data.project);
    } catch (err) {
      setFormError(err.message || 'Could not create project.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <aside className="planner-card sidebar-card" aria-label="Projects">
      <div className="panel-header-row">
        <div>
          <p className="planner-eyebrow">Projects</p>
          <h2 className="panel-heading">Your folders</h2>
        </div>
        <button
          type="button"
          className="btn btn-compact"
          onClick={() => {
            setShowForm((prev) => !prev);
            setFormError('');
          }}
        >
          {showForm ? 'Close' : 'New'}
        </button>
      </div>

      {showForm && (
        <form className="inline-box form-stack" onSubmit={handleCreate} noValidate>
          {formError && (
            <div className="banner-error banner-tight" role="alert">
              {formError}
            </div>
          )}

          <div className="field">
            <label htmlFor="new-project-name">Project name</label>
            <input
              id="new-project-name"
              className="input"
              type="text"
              placeholder="e.g. Website Launch"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={creating}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="new-project-desc">Description (optional)</label>
            <textarea
              id="new-project-desc"
              className="input textarea-sm"
              placeholder="Short note about this project"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={creating}
              rows={2}
            />
          </div>

          <button type="submit" className="btn btn-full" disabled={creating}>
            {creating ? 'Creating...' : 'Create project'}
          </button>
        </form>
      )}

      {error && (
        <div className="banner-error banner-tight" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="empty-state">Loading projects...</div>
      ) : projects.length === 0 ? (
        <div className="empty-state">
          No projects yet. Click <strong>New</strong> above to create your first project.
        </div>
      ) : (
        <ul className="project-list">
          {projects.map((project) => {
            const active = project.id === selectedProjectId;
            return (
              <li key={project.id}>
                <button
                  type="button"
                  className={`project-item ${active ? 'active' : ''}`}
                  onClick={() => onSelect(project.id)}
                >
                  <span className="project-item-title">{project.name}</span>
                  <span className="project-item-meta">
                    <span className={`tag ${project.isOwner ? 'tag-owner' : ''}`}>
                      {project.isOwner ? 'Owner' : 'Member'}
                    </span>
                    <span>
                      {project.memberCount} {project.memberCount === 1 ? 'member' : 'members'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
