// In-memory data store with seed data. Swap for a real database in your app;
// the routes only use the functions exported here. Data resets on restart.

const { randomUUID } = require('crypto');

const members = [
    { id: 'u_alice', name: 'Alice Martin', email: 'alice@acme.test', role: 'Engineering lead' },
    { id: 'u_bob', name: 'Bob Chen', email: 'bob@acme.test', role: 'Backend engineer' },
    { id: 'u_carol', name: 'Carol Diaz', email: 'carol@acme.test', role: 'Product designer' },
    { id: 'u_dan', name: 'Dan Okafor', email: 'dan@acme.test', role: 'QA engineer' },
];

const projects = [
    { id: 'p_web', name: 'Website relaunch', description: 'New marketing site and pricing page', ownerId: 'u_carol' },
    { id: 'p_api', name: 'Public API v2', description: 'Versioned REST API with API keys', ownerId: 'u_alice' },
];

const daysFromNow = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const now = () => new Date().toISOString();

let taskCounter = 0;
const nextTaskId = () => `T-${String(++taskCounter).padStart(3, '0')}`;

const tasks = [
    ['p_web', 'Design new pricing page', 'u_carol', 'in_progress', 'high', 3],
    ['p_web', 'Migrate blog posts to the new CMS', 'u_bob', 'todo', 'medium', 10],
    ['p_web', 'Fix broken links reported by the SEO audit', 'u_dan', 'done', 'low', -2],
    ['p_api', 'Write OpenAPI spec for /v2/orders', 'u_alice', 'in_review', 'high', 1],
    ['p_api', 'Add rate limiting per API key', 'u_bob', 'in_progress', 'urgent', -1],
    ['p_api', 'Load-test the search endpoint', 'u_dan', 'todo', 'medium', 7],
    ['p_api', 'Deprecation notice for v1 clients', null, 'todo', 'low', 21],
].map(([projectId, title, assigneeId, status, priority, dueInDays]) => ({
    id: nextTaskId(),
    projectId,
    title,
    description: '',
    assigneeId,
    status,
    priority,
    dueDate: daysFromNow(dueInDays),
    comments: [],
    createdAt: now(),
    updatedAt: now(),
}));

module.exports = {
    STATUSES: ['todo', 'in_progress', 'in_review', 'done'],
    PRIORITIES: ['low', 'medium', 'high', 'urgent'],

    listMembers: () => members,
    findMember: (id) => members.find((m) => m.id === id),
    listProjects: () => projects,
    findProject: (id) => projects.find((p) => p.id === id),

    listTasks: () => tasks,
    findTask: (id) => tasks.find((t) => t.id.toLowerCase() === String(id).toLowerCase()),
    createTask(fields) {
        const task = { id: nextTaskId(), description: '', assigneeId: null, dueDate: null, comments: [], ...fields, createdAt: now(), updatedAt: now() };
        tasks.push(task);
        return task;
    },
    updateTask(task, fields) {
        Object.assign(task, fields, { updatedAt: now() });
        return task;
    },
    deleteTask(task) {
        tasks.splice(tasks.indexOf(task), 1);
    },
    addComment(task, { authorId, body }) {
        const comment = { id: randomUUID(), authorId, body, createdAt: now() };
        task.comments.push(comment);
        task.updatedAt = now();
        return comment;
    },
};
