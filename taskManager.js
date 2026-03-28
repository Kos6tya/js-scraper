const tasks = new Map(); 

export function createTask(taskId, siteName) {
    const task = {
        id: taskId,
        siteName: siteName,
        status: 'pending', 
        message: 'Task created and awaiting execution.',
        startTime: new Date(),
        lastUpdateTime: new Date(),
        result: null,
        error: null,
    };
    tasks.set(taskId, task);
    console.log(`[TaskManager] Task created: ${taskId} for site ${siteName}`);
    return task;
}

export function updateTask(taskId, updates) {
    if (tasks.has(taskId)) {
        const task = tasks.get(taskId);
        Object.assign(task, updates, { lastUpdateTime: new Date() });
        return task;
    }
    console.warn(`[TaskManager] Attempted to update non-existent task: ${taskId}`);
    return null;
}

export function getTask(taskId) {
    return tasks.get(taskId) || null;
}

function cleanupOldTasks() {
    const cutoff = Date.now() - (24 * 60 * 60 * 1000); 
    for (const [taskId, task] of tasks.entries()) {
        if (task.startTime.getTime() < cutoff && (task.status === 'completed' || task.status === 'failed')) {
            tasks.delete(taskId);
            console.log(`[TaskManager] Cleaned up old task: ${taskId}`);
        }
    }
}
// setInterval(cleanupOldTasks, 60 * 60 * 1000); 