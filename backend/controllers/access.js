import Staff from '../models/Staff.js';

/** Who is this user in relation to a complaint? Shared by the complaint and comment controllers. */
export async function accessFor(user, complaint) {
  const isAdmin = user.role === 'admin';
  const isOwner = String(complaint.userId?._id || complaint.userId) === String(user._id);
  let staff = null; let isAssignedStaff = false;
  if (user.role === 'staff') { staff = await Staff.findOne({ userId: user._id }); isAssignedStaff = Boolean(staff && complaint.assignedTo && String(complaint.assignedTo._id || complaint.assignedTo) === String(staff._id)); }
  return { isAdmin, isOwner, isAssignedStaff, staff };
}
