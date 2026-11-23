// A list from the API, or [] when the server sent anything else (null, {}, a string...).
// `value ?? []` only covers null/undefined; an object where a list was expected still crashes .map().
export const asArray = (value) => (Array.isArray(value) ? value : []);
