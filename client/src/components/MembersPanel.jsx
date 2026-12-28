import { useState } from 'react';
import { addProjectMember, removeProjectMember } from '../api/projects.js';

export function MembersPanel({ project, onProjectUpdated }) {
  const [email, setEmail] = useState('');
  const [busyId, setBusyId] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleAddMember(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    const trimmed = email.trim();
    if (!trimmed) {
      setError('Enter the email address of a registered user.');
      return;
    }

    setAdding(true);
    try {
      const data = await addProjectMember(project.id, trimmed);
      setEmail('');
      setNotice(`Added ${data.addedMember.name} (${data.addedMember.email}).`);
      onProjectUpdated(data.project);
    } catch (err) {
      setError(err.message || 'Could not add member.');
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(member) {
    setError('');
    setNotice('');
    setBusyId(member.id);
    try {
      const data = await removeProjectMember(project.id, member.id);
      setNotice(`Removed ${member.name} from this project.`);
      onProjectUpdated(data.project);
    } catch (err) {
      setError(err.message || 'Could not remove member.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="inline-box members-panel">
      <div className="panel-header-row" style={{ marginBottom: '0.75rem' }}>
        <h3 className="section-subheading">Members ({project.members.length})</h3>
        {!project.isOwner && (
          <span className="muted-small">Only the owner can add or remove members.</span>
        )}
      </div>

      {error && (
        <div className="banner-error banner-tight" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="banner-note banner-tight" role="status">
          {notice}
        </div>
      )}

      <ul className="member-list">
        {project.members.map((member) => {
          const isOwner = member.id === project.owner?.id;
          return (
            <li key={member.id} className="member-row">
              <div className="member-info">
                <span className="member-name">{member.name}</span>
                <span className="member-email">{member.email}</span>
              </div>
              <div className="member-actions">
                <span className={`tag ${isOwner ? 'tag-owner' : ''}`}>
                  {isOwner ? 'Owner' : 'Member'}
                </span>
                {project.isOwner && !isOwner && (
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    onClick={() => handleRemove(member)}
                    disabled={busyId === member.id}
                  >
                    {busyId === member.id ? 'Removing...' : 'Remove'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {project.isOwner && (
        <form className="member-add-form" onSubmit={handleAddMember} noValidate>
          <input
            type="email"
            className="input"
            placeholder="Invite member by email"
            aria-label="Member email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={adding}
            required
          />
          <button type="submit" className="btn" disabled={adding}>
            {adding ? 'Adding...' : 'Add member'}
          </button>
        </form>
      )}
    </div>
  );
}
