const deleteByPath = (obj, path) => {
  const parts = path.split('.');
  const last = parts.pop();
  let cur = obj;
  for (const p of parts) {
    cur = cur?.[p];
    if (!cur) return;
  }
  delete cur[last];
};

/** Maps _id to id, drops __v and any private paths as a safety net against leaking secrets. */
export function toJSONPlugin(schema, { private: priv = [] } = {}) {
  schema.set('toJSON', {
    versionKey: false,
    transform(_doc, ret) {
      ret.id = ret._id?.toString();
      delete ret._id;
      priv.forEach((p) => deleteByPath(ret, p));
      return ret;
    },
  });
}
