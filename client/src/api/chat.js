import { apiRequest } from './http.js';

export function sendChatMessage({ messages, projectId }) {
  return apiRequest('/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      messages,
      ...(projectId ? { projectId } : {}),
    }),
  });
}
