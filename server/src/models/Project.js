import mongoose from 'mongoose';

const projectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Always includes the owner as well as invited members
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
  },
  {
    timestamps: true,
  }
);

projectSchema.index({ members: 1 });

export function serializeUserSummary(userDoc) {
  if (!userDoc) return null;
  if (typeof userDoc === 'object' && userDoc._id) {
    return {
      id: userDoc._id.toString(),
      name: userDoc.name,
      email: userDoc.email,
    };
  }
  return { id: userDoc.toString() };
}

export function serializeProject(projectDoc, currentUserId) {
  const ownerId = projectDoc.owner?._id
    ? projectDoc.owner._id.toString()
    : projectDoc.owner.toString();

  const members = Array.isArray(projectDoc.members)
    ? projectDoc.members.map(serializeUserSummary)
    : [];

  return {
    id: projectDoc._id.toString(),
    name: projectDoc.name,
    description: projectDoc.description || '',
    owner: serializeUserSummary(projectDoc.owner),
    members,
    memberCount: members.length,
    isOwner: currentUserId ? ownerId === currentUserId.toString() : false,
    createdAt: projectDoc.createdAt,
    updatedAt: projectDoc.updatedAt,
  };
}

export const Project = mongoose.model('Project', projectSchema);
