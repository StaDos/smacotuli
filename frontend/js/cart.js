// ===== Стан кошика =====
const Cart = (() => {
  const KEY = 'smakotuli_cart';
  let items = JSON.parse(localStorage.getItem(KEY) || '{}'); // { id: qty }

  const save = () => localStorage.setItem(KEY, JSON.stringify(items));
  const getItems = () => ({ ...items });
  const totalCount = () => Object.values(items).reduce((s, q) => s + q, 0);

  const add = (id, qty = 0.5) => {
    items[id] = (items[id] || 0) + qty;
    if (items[id] <= 0) delete items[id];
    save();
    return items[id] || 0;
  };

  const remove = (id) => {
    delete items[id];
    save();
  };

  const setQty = (id, qty) => {
    if (qty <= 0) delete items[id];
    else items[id] = qty;
    save();
  };

  const clear = () => { items = {}; save(); };

  return { getItems, totalCount, add, remove, setQty, clear };
})();
