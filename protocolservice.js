const ProtocolService = (() => {
  let rawData = null;
  let protocols = [];

  async function load(url = './stmfd_protocols.json') {
    if (rawData) return rawData;

    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Failed to load protocols (${response.status})`);
    }

    rawData = await response.json();
    protocols = [];

    (rawData.categories || []).forEach((category, catIdx) => {
      (category.protocols || []).forEach((proto, protoIdx) => {
        const title = (proto.title || '').trim();
        const content = (proto.content || '')
          .replace(/\r\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();

        protocols.push({
          id: proto.id || `proto-${catIdx}-${protoIdx}`,
          category: (category.title || 'General').trim(),
          title,
          content
        });
      });
    });

    return rawData;
  }

  function getCategories() {
    return (rawData && rawData.categories) || [];
  }

  function getAll() {
    return protocols;
  }

  function search(query = '', categoryTitle = 'ALL') {
    const q = query.trim().toLowerCase();

    return protocols.filter((item) => {
      const matchesCategory =
        categoryTitle === 'ALL' || item.category === categoryTitle;
      if (!matchesCategory) return false;

      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q)
      );
    });
  }

  return { load, getCategories, getAll, search };
})();
