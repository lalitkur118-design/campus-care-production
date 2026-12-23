export const ANONYMOUS_NAME = 'Anonymous student';
const hiddenUser = { _id: null, name: ANONYMOUS_NAME };

/** True when this viewer must not learn who submitted the complaint (everyone except the submitter and admins). */
export const mustHideIdentity = (complaint, access) => Boolean(complaint.anonymous && !access.isAdmin && !access.isOwner);

/** Plain-object copy of a complaint with the submitter replaced by a placeholder. */
export function redactComplaint(complaint) {
  const plain = typeof complaint.toObject === 'function' ? complaint.toObject() : { ...complaint };
  return { ...plain, userId: hiddenUser, followers: undefined };
}

/** Same for timeline entries / comments written by the submitter. */
export function redactAuthored(items, ownerId, { idField = 'performedBy', nameField = 'performedByName' } = {}) {
  return items.map(item => {
    const plain = typeof item.toObject === 'function' ? item.toObject() : { ...item };
    const authorId = String(plain[idField]?._id || plain[idField] || '');
    if (authorId && authorId === String(ownerId)) return { ...plain, [idField]: { _id: null, name: ANONYMOUS_NAME, role: 'student' }, [nameField]: ANONYMOUS_NAME };
    return plain;
  });
}
