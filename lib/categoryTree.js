function buildTree(categories) {
  const byId = new Map(categories.map((c) => [c.id, { ...c, children: [] }]));
  const roots = [];
  for (const c of byId.values()) {
    if (c.parent_id && byId.has(c.parent_id)) {
      byId.get(c.parent_id).children.push(c);
    } else {
      roots.push(c);
    }
  }
  const sortRec = (nodes) => {
    nodes.sort((a, b) => {
      const an = (a.name || '').toString();
      const bn = (b.name || '').toString();
      const cmp = an.localeCompare(bn, 'de', { sensitivity: 'base' });
      if (cmp !== 0) return cmp;
      return (a.id || 0) - (b.id || 0);
    });
    for (const n of nodes) sortRec(n.children);
  };
  sortRec(roots);
  return roots;
}

function flattenTree(tree, depth = 0, acc = []) {
  for (const n of tree) {
    acc.push({ ...n, depth });
    if (n.children && n.children.length) flattenTree(n.children, depth + 1, acc);
  }
  return acc;
}

function toIndentedOptions(flat) {
  return flat.map((c) => {
    const indent = c.depth ? `${'—'.repeat(c.depth)} ` : '';
    return { id: c.id, name: c.name, label: `${indent}${c.name}`, parent_id: c.parent_id, depth: c.depth };
  });
}

module.exports = { buildTree, flattenTree, toIndentedOptions };

