import mongoose from 'mongoose';
import { serializeUserSummary } from './Project.js';

export const TASK_STATUSES = ['todo', 'in_progress', 'done'];
export const TASK_PRIORITIES = ['low', 'medium', 'high'];

const taskSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 160,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'todo',
      index: true,
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: 'medium',
      index: true,
    },
    dueDate: {
      type: Date,
      default: null,
    },
    assignee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

taskSchema.index({ project: 1, status: 1, priority: 1 });

export function serializeTask(taskDoc) {
  const projectSummary =
    taskDoc.project && typeof taskDoc.project === 'object' && taskDoc.project._id
      ? {
          id: taskDoc.project._id.toString(),
          name: taskDoc.project.name,
        }
      : { id: taskDoc.project.toString() };

  return {
    id: taskDoc._id.toString(),
    projectId: projectSummary.id,
    projectName: projectSummary.name || '',
    title: taskDoc.title,
    description: taskDoc.description || '',
    status: taskDoc.status,
    priority: taskDoc.priority,
    dueDate: taskDoc.dueDate ? taskDoc.dueDate.toISOString().slice(0, 10) : null,
    assignee: taskDoc.assignee ? serializeUserSummary(taskDoc.assignee) : null,
    createdBy: taskDoc.createdBy ? serializeUserSummary(taskDoc.createdBy) : null,
    createdAt: taskDoc.createdAt,
    updatedAt: taskDoc.updatedAt,
  };
}

export const Task = mongoose.model('Task', taskSchema);
