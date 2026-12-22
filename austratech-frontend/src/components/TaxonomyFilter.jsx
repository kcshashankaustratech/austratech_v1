import { useEffect, useState } from 'react';
import { adminRequest as api } from '../lib/api';

// [query parameter (content field key), taxonomy key] per listing type, from the backend content definitions.
const FIELDS = { 'blog-post': [['category', 'blog-category'], ['tags', 'tag']], project: [['category', 'project-category']] };

export default function TaxonomyFilter({ type, value, onChange }) {
  const [groups, setGroups] = useState([]), [error, setError] = useState('');
  useEffect(() => {
    let live = true; setGroups([]); setError('');
    if (FIELDS[type]) api('/public/taxonomies').then(async ({ data }) => {
      const found = await Promise.all(FIELDS[type].map(async ([field, key]) => {
        const tax = data.find((t) => t.key === key);
        return tax && { field, name: tax.name, terms: (await api(`/public/taxonomies/${key}?inUse=true`)).data };
      }));
      if (live) setGroups(found.filter((g) => g?.terms.length));
    }).catch(() => live && setError('Filters could not be loaded.'));
    return () => { live = false; };
  }, [type]);
  return <>{error && <p role="status">{error}</p>}{groups.map((g) => <label key={g.field} style={{ marginRight: 16 }}>{g.name}{' '}
    <select value={value[g.field] || ''} onChange={(e) => onChange({ ...value, [g.field]: e.target.value })}><option value="">All</option>{g.terms.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}</select></label>)}</>;
}
