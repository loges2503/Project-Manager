import { apiRequest } from './http.js';

export function listProjects() {
  return apiRequest('/api/projects', { method: 'GET' });
}

export function createProject({ name, description }) {
  return apiRequest('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name, description }),
  });
}

export function addProjectMember(projectId, email) {
  return apiRequest(`/api/projects/${projectId}/members`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function removeProjectMember(projectId, memberId) {
  return apiRequest(`/api/projects/${projectId}/members/${memberId}`, {
    method: 'DELETE',
  });
}
