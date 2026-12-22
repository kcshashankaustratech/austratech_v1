import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { adminRequest as api } from '../lib/api';

let cache; // one request per page load
const load = () => cache ||= api('/public/redirects').then((r) => r.data).catch(() => { cache = null; return []; });

export default function Redirects() {
  const { pathname } = useLocation();
  const [list, setList] = useState([]);
  useEffect(() => { load().then(setList); }, []);
  const path = pathname.replace(/(.)\/+$/, '$1');
  const hit = list.find((r) => r.from === path);
  return hit && hit.to !== path ? <Navigate to={hit.to} replace /> : null;
}
