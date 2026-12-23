/** True for a unique-index violation. MongoDB reports error code 11000. */
export const isDuplicateKey = error => Boolean(error) && error.code === 11000;
