import { useState, useCallback, useMemo } from "react";

// Orden de una tabla al hacer click en los encabezados.
// thProps(col, style) da las props del <th>; icon(col) la flecha de orden.
export function useSort(data, defaultKey='', defaultDir='asc') {
  const [sortKey, setSortKey] = useState(defaultKey);
  const [sortDir, setSortDir] = useState(defaultDir);

  const toggle = useCallback((key) => {
    setSortKey(prev => {
      if (prev === key) { setSortDir(d => d==='asc'?'desc':'asc'); return prev; }
      setSortDir('asc'); return key;
    });
  }, []);

  const sorted = useMemo(() => {
    if (!sortKey || !data?.length) return data || [];
    return [...data].sort((a, b) => {
      const av = a[sortKey] ?? '', bv = b[sortKey] ?? '';
      const an = parseFloat(av), bn = parseFloat(bv);
      const cmp = !isNaN(an)&&!isNaN(bn) ? an-bn : String(av).localeCompare(String(bv),'es',{sensitivity:'base'});
      return sortDir==='asc' ? cmp : -cmp;
    });
  }, [data, sortKey, sortDir]);

  const thProps = useCallback((col, style={}) => ({
    onClick: () => toggle(col),
    style: {...style, cursor:'pointer', userSelect:'none', whiteSpace:'nowrap'},
    'data-sort': col,
  }), [toggle]);

  const icon = (col) => <span style={{opacity:sortKey===col?1:0.3,marginLeft:4,fontSize:10}}>
    {sortKey===col?(sortDir==='asc'?'↑':'↓'):'↕'}
  </span>;

  return { sorted, sortKey, sortDir, thProps, icon };
}
