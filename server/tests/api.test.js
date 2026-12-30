import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/project_manager_assistant_test';

// Safety check: refuse to drop any database that doesn't clearly look like a test DB
function assertSafeTestDatabase(dbName) {
  if (!dbName || !dbName.toLowerCase().includes('test')) {
    throw new Error(`Refusing to run destructive test cleanup against non-test DB: "${dbName}"`);
  }
}

let server;
let baseUrl;
let originalGeminiKey;

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

before(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-at-least-16-chars';
  originalGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = '';

  await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  assertSafeTestDatabase(mongoose.connection.name);
  await mongoose.connection.dropDatabase();

  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (originalGeminiKey !== undefined) {
    process.env.GEMINI_API_KEY = originalGeminiKey;
  } else {
    delete process.env.GEMINI_API_KEY;
  }

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (mongoose.connection.readyState === 1) {
    assertSafeTestDatabase(mongoose.connection.name);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

describe('Project Manager Assistant API Integration Tests', () => {
  let ownerToken;
  let memberToken;
  let memberId;
  let outsiderToken;
  let outsiderId;
  let projectId;
  let assignedTaskId;

  it('GET /api/health returns ok status', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('registers users, prevents duplicate email, and authenticates /api/auth/me', async () => {
    const owner = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice Owner', email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(owner.status, 201);
    assert.ok(owner.data.token);
    ownerToken = owner.data.token;

    const duplicate = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice Dup', email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(duplicate.status, 409);

    const wrongPass = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'wrongpassword' },
    });
    assert.equal(wrongPass.status, 401);

    const member = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob Member', email: 'bob@example.com', password: 'password123' },
    });
    assert.equal(member.status, 201);
    memberToken = member.data.token;
    memberId = member.data.user.id;

    const outsider = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Eve Outsider', email: 'eve@example.com', password: 'password123' },
    });
    assert.equal(outsider.status, 201);
    outsiderToken = outsider.data.token;
    outsiderId = outsider.data.user.id;

    const noAuth = await api('/api/auth/me');
    assert.equal(noAuth.status, 401);

    const me = await api('/api/auth/me', { token: ownerToken });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'alice@example.com');
  });

  it('enforces project ownership and member RBAC', async () => {
    const created = await api('/api/projects', {
      method: 'POST',
      token: ownerToken,
      body: { name: 'Launch Website', description: 'Q1 release tasks' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.project.isOwner, true);
    assert.equal(created.data.project.memberCount, 1);
    projectId = created.data.project.id;

    // Outsider cannot view project or its members
    const forbiddenProject = await api(`/api/projects/${projectId}`, { token: outsiderToken });
    assert.equal(forbiddenProject.status, 403);

    const forbiddenMembers = await api(`/api/projects/${projectId}/members`, {
      token: outsiderToken,
    });
    assert.equal(forbiddenMembers.status, 403);

    // Owner invites Bob
    const addMember = await api(`/api/projects/${projectId}/members`, {
      method: 'POST',
      token: ownerToken,
      body: { email: 'bob@example.com' },
    });
    assert.equal(addMember.status, 201);
    assert.equal(addMember.data.project.memberCount, 2);

    // Member can view the project, but cannot invite or remove members
    const memberView = await api(`/api/projects/${projectId}`, { token: memberToken });
    assert.equal(memberView.status, 200);
    assert.equal(memberView.data.project.isOwner, false);

    const memberInvite = await api(`/api/projects/${projectId}/members`, {
      method: 'POST',
      token: memberToken,
      body: { email: 'eve@example.com' },
    });
    assert.equal(memberInvite.status, 403);
  });

  it('validates assignees, tracks task diffs, and handles regex-safe search', async () => {
    // Reject assigning to a non-member
    const badAssignee = await api('/api/tasks', {
      method: 'POST',
      token: ownerToken,
      body: { projectId, title: 'Invalid assignee task', assigneeId: outsiderId },
    });
    assert.equal(badAssignee.status, 400);

    // Outsider cannot create tasks in the project
    const outsiderCreate = await api('/api/tasks', {
      method: 'POST',
      token: outsiderToken,
      body: { projectId, title: 'Unauthorized task' },
    });
    assert.equal(outsiderCreate.status, 403);

    // Create task assigned to member with special regex characters in title
    const createdTask = await api('/api/tasks', {
      method: 'POST',
      token: ownerToken,
      body: {
        projectId,
        title: 'Fix C++ parser [urgent]',
        priority: 'high',
        status: 'todo',
        assigneeId: memberId,
      },
    });
    assert.equal(createdTask.status, 201);
    assignedTaskId = createdTask.data.task.id;

    // Update task and assert structured before/after changes array
    const updated = await api(`/api/tasks/${assignedTaskId}`, {
      method: 'PATCH',
      token: memberToken,
      body: { status: 'in_progress', priority: 'medium' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.task.status, 'in_progress');
    assert.equal(updated.data.task.priority, 'medium');
    assert.deepEqual(updated.data.changes, [
      { field: 'status', from: 'todo', to: 'in_progress' },
      { field: 'priority', from: 'high', to: 'medium' },
    ]);

    // Regex metacharacters in search query should match literally without crashing
    const regexSearch = await api(
      `/api/tasks?projectId=${projectId}&q=${encodeURIComponent('C++ parser [urgent]')}`,
      { token: ownerToken }
    );
    assert.equal(regexSearch.status, 200);
    assert.equal(regexSearch.data.tasks.length, 1);
    assert.equal(regexSearch.data.tasks[0].id, assignedTaskId);
  });

  it('paginates GET /api/tasks deterministically and validates query params', async () => {
    // Add 6 more tasks so total in project = 7
    for (let i = 1; i <= 6; i += 1) {
      const res = await api('/api/tasks', {
        method: 'POST',
        token: ownerToken,
        body: { projectId, title: `Paginated task ${i}` },
      });
      assert.equal(res.status, 201);
    }

    const page1 = await api(`/api/tasks?projectId=${projectId}&page=1&limit=3`, {
      token: ownerToken,
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.data.tasks.length, 3);
    assert.deepEqual(page1.data.pagination, {
      page: 1,
      limit: 3,
      total: 7,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const page2 = await api(`/api/tasks?projectId=${projectId}&page=2&limit=3`, {
      token: ownerToken,
    });
    assert.equal(page2.status, 200);
    assert.equal(page2.data.tasks.length, 3);
    assert.deepEqual(page2.data.pagination, {
      page: 2,
      limit: 3,
      total: 7,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });

    const page3 = await api(`/api/tasks?projectId=${projectId}&page=3&limit=3`, {
      token: ownerToken,
    });
    assert.equal(page3.status, 200);
    assert.equal(page3.data.tasks.length, 1);
    assert.deepEqual(page3.data.pagination, {
      page: 3,
      limit: 3,
      total: 7,
      totalPages: 3,
      hasNextPage: false,
      hasPrevPage: true,
    });

    // No duplicate task IDs across all 3 pages
    const allIds = [
      ...page1.data.tasks,
      ...page2.data.tasks,
      ...page3.data.tasks,
    ].map((t) => t.id);
    assert.equal(new Set(allIds).size, 7);

    // Invalid pagination params return 400
    const badPage = await api(`/api/tasks?projectId=${projectId}&page=0`, { token: ownerToken });
    assert.equal(badPage.status, 400);

    const badLimit = await api(`/api/tasks?projectId=${projectId}&limit=abc`, {
      token: ownerToken,
    });
    assert.equal(badLimit.status, 400);

    // Limit above max (100) is safely clamped
    const clamped = await api(`/api/tasks?projectId=${projectId}&limit=500`, { token: ownerToken });
    assert.equal(clamped.status, 200);
    assert.equal(clamped.data.pagination.limit, 100);

    // Outsider with no projects receives empty tasks + zeroed pagination
    const emptyRes = await api('/api/tasks', { token: outsiderToken });
    assert.equal(emptyRes.status, 200);
    assert.deepEqual(emptyRes.data.tasks, []);
    assert.equal(emptyRes.data.pagination.total, 0);
  });

  it('unassigns tasks and revokes access when a member is removed', async () => {
    const removed = await api(`/api/projects/${projectId}/members/${memberId}`, {
      method: 'DELETE',
      token: ownerToken,
    });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.project.memberCount, 1);

    // Task previously assigned to Bob is now unassigned
    const taskAfter = await api(`/api/tasks/${assignedTaskId}`, { token: ownerToken });
    assert.equal(taskAfter.status, 200);
    assert.equal(taskAfter.data.task.assignee, null);

    // Bob immediately loses access
    const bobAccess = await api(`/api/projects/${projectId}`, { token: memberToken });
    assert.equal(bobAccess.status, 403);
  });

  it('protects POST /api/chat and validates missing Gemini key / empty messages', async () => {
    const unauth = await api('/api/chat', {
      method: 'POST',
      body: { messages: [{ role: 'user', content: 'hi' }] },
    });
    assert.equal(unauth.status, 401);

    const missingKey = await api('/api/chat', {
      method: 'POST',
      token: ownerToken,
      body: { messages: [{ role: 'user', content: 'list my projects' }] },
    });
    assert.equal(missingKey.status, 503);

    // Empty message array returns 400 cleanly once key is present
    process.env.GEMINI_API_KEY = 'dummy-test-key';
    const emptyMessages = await api('/api/chat', {
      method: 'POST',
      token: ownerToken,
      body: { messages: [] },
    });
    assert.equal(emptyMessages.status, 400);
    process.env.GEMINI_API_KEY = '';
  });
});
