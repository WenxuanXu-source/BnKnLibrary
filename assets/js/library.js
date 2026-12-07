/* Wenxuan Xu's Library — reads data/citations.json and renders the public catalogue. */

const DATA_URL = 'data/citations.json';
const PAGE_SIZE = 30;
const NOTES_URL = 'https://notes.wenxuanxu.uk/';
const MAIN_URL = 'https://www.wenxuanxu.uk/';

const TYPE_LABELS = {
  book: '書籍',
  article: '論文',
  chapter: '篇章',
  paper: '會議論文',
  thesis: '學位論文',
  review: '書評',
  report: '報告',
  news: '新聞',
  web: '網路資源',
  other: '其他',
};

const BOOK_TYPES = new Set(['book', 'chapter']);
const PAPER_TYPES = new Set(['article', 'paper', 'thesis', 'review', 'report']);

const state = {
  data: null,
  citations: [],
  categories: [],
  catMap: new Map(),
  filtered: [],
  shown: 0,
  type: 'all',
  cat: 'all',
  q: '',
  sort: 'updated',
  openId: null,
  lastFocus: null,
};

const $ = (selector) => document.querySelector(selector);
const grid = $('#cite-grid');
const emptyState = $('#empty');
const loadMoreWrap = $('#load-more-wrap');
const loadMoreButton = $('#load-more');
const loadNote = $('#load-note');
const resultCount = $('#result-count');
const modalRoot = $('#modal-root');
const toastNode = $('#toast');

const collator = new Intl.Collator('zh-Hant', { sensitivity: 'base', numeric: true });

/* ---------------- utilities ---------------- */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function isCJK(value) {
  return /[\u3400-\u9fff]/.test(String(value || ''));
}

function safeUrl(value) {
  const url = String(value || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

function asArray(value) {
  return Array.isArray(value) ? value.filter((item) => item !== null && item !== undefined && item !== '') : [];
}

function typeLabel(type) {
  return TYPE_LABELS[type] || '文獻';
}

function typeGroup(type) {
  if (BOOK_TYPES.has(type)) return 'books';
  if (PAPER_TYPES.has(type)) return 'papers';
  return 'other';
}

function yearOf(citation) {
  const match = String(citation.year || '').match(/(1[5-9]\d{2}|20\d{2})/);
  return match ? match[1] : '';
}

function firstAuthor(citation) {
  return asArray(citation.authors)[0] || '';
}

function authorText(citation) {
  return asArray(citation.authors).join('、');
}

function venueLine(citation) {
  const parts = [];
  if (BOOK_TYPES.has(citation.type)) {
    if (citation.publisher) parts.push(citation.publisher);
    if (citation.place) parts.push(citation.place);
  } else {
    if (citation.journal) parts.push(citation.journal);
    if (citation.volume) parts.push(`vol. ${citation.volume}`);
    if (citation.issue) parts.push(`no. ${citation.issue}`);
    if (citation.pages) parts.push(`pp. ${citation.pages}`);
    if (!parts.length && citation.publisher) parts.push(citation.publisher);
  }
  if (!parts.length) parts.push(typeLabel(citation.type));
  return parts.join(' · ');
}

function categoryNames(citation) {
  const names = [];
  for (const id of asArray(citation.categories)) {
    const category = state.catMap.get(String(id));
    names.push(category ? category.name : String(id));
  }
  if (citation.collection && !names.includes(citation.collection)) names.push(citation.collection);
  return [...new Set(names.filter(Boolean))];
}

function normalizeCitation(raw) {
  return {
    ...raw,
    id: String(raw.id || ''),
    type: raw.type || 'other',
    title: String(raw.title || '').trim(),
    subtitle: String(raw.subtitle || '').trim(),
    authors: asArray(raw.authors).map(String),
    editors: asArray(raw.editors).map(String),
    translators: asArray(raw.translators).map(String),
    keywords: asArray(raw.keywords).map(String),
    categories: asArray(raw.categories).map(String),
    year: String(raw.year || '').trim(),
    language: String(raw.language || '').trim(),
    updatedAt: raw.updatedAt || raw.createdAt || '',
    createdAt: raw.createdAt || raw.updatedAt || '',
  };
}

function normalizeData(raw) {
  const citations = (Array.isArray(raw.citations) ? raw.citations : [])
    .map(normalizeCitation)
    .filter((citation) => citation.id && citation.title);
  const categories = (Array.isArray(raw.categories) ? raw.categories : []).map((category) => ({
    id: String(category.id || category.name || ''),
    name: String(category.name || category.id || ''),
    description: String(category.description || ''),
    order: Number(category.order) || 0,
  })).filter((category) => category.id);
  const known = new Set(categories.map((category) => category.id));
  for (const citation of citations) {
    for (const id of citation.categories) {
      if (known.has(id)) continue;
      known.add(id);
      categories.push({ id, name: id, description: '', order: 999 });
    }
  }
  categories.sort((a, b) => (a.order - b.order) || collator.compare(a.name, b.name));
  return { ...raw, citations, categories };
}

function citationText(citation) {
  const zh = isCJK(citation.title) || /^zh/i.test(citation.language) || (!citation.language && isCJK(authorText(citation)));
  const authors = asArray(citation.authors);
  const translators = asArray(citation.translators);
  const year = yearOf(citation) || citation.year || (zh ? '出版年不詳' : 'n.d.');
  const T0 = '\u0001';
  const T1 = '\u0002';
  let text = '';

  if (zh) {
    const who = authors.length ? authors.join('、') : '佚名';
    const tr = translators.length ? `，${translators.join('、')}譯` : '';
    if (BOOK_TYPES.has(citation.type)) {
      text = `${who}：《${T0}${citation.title}${T1}》${tr}，${citation.place || '出版地不詳'}：${citation.publisher || '出版社不詳'}，${year}。`;
    } else {
      const venue = citation.journal || citation.publisher || '';
      const volume = citation.volume ? `第 ${citation.volume} 卷` : '';
      const issue = citation.issue ? `第 ${citation.issue} 期` : '';
      const serial = [volume, issue].filter(Boolean).join('');
      text = `${who}：〈${T0}${citation.title}${T1}〉${tr}，${venue ? `${venue}，` : ''}${serial ? `${serial}，` : ''}${year}${citation.pages ? `，頁 ${citation.pages}` : ''}。`;
    }
  } else {
    const joinAuthors = (list) => {
      if (list.length < 2) return list[0] || '';
      if (list.length === 2) return `${list[0]} and ${list[1]}`;
      return `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}`;
    };
    const who = joinAuthors(authors);
    const tr = translators.length ? `Translated by ${joinAuthors(translators)}.` : '';
    if (BOOK_TYPES.has(citation.type)) {
      text = [
        who ? `${who}.` : '',
        `${T0}${citation.title}${T1}.`,
        citation.edition ? `${citation.edition}.` : '',
        tr,
        `${citation.place || 'n.p.'}: ${citation.publisher || 'n.p.'}, ${year}.`,
      ].filter(Boolean).join(' ');
    } else {
      const serial = `${citation.journal || citation.publisher || ''}${citation.volume ? ` ${citation.volume}` : ''}${citation.issue ? `(${citation.issue})` : ''}${year ? ` (${year})` : ''}${citation.pages ? `: ${citation.pages}` : ''}`;
      text = [
        who ? `${who}.` : '',
        `“${T0}${citation.title}${T1}.”`,
        serial ? `${serial}.` : '',
        citation.doi ? `https://doi.org/${citation.doi}` : '',
      ].filter(Boolean).join(' ');
    }
  }

  return {
    text: text.replaceAll(T0, '').replaceAll(T1, ''),
    html: escapeHtml(text).replaceAll(T0, '<cite>').replaceAll(T1, '</cite>'),
  };
}

function showToast(message) {
  toastNode.textContent = message;
  toastNode.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toastNode.hidden = true; }, 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Citation 已複製');
    return;
  } catch (error) {
    /* fall through to the legacy path */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
    showToast('Citation 已複製');
  } catch (error) {
    showToast('複製失敗，請手動選取。');
  }
  area.remove();
}

/* ---------------- data loading ---------------- */

async function load() {
  resultCount.textContent = '載入書目…';
  try {
    const response = await fetch(DATA_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const raw = await response.json();
    state.data = normalizeData(raw);
    state.citations = state.data.citations;
    state.categories = state.data.categories;
    state.catMap = new Map(state.categories.map((category) => [category.id, category]));
    renderStats();
    renderCategoryOptions();
    applyFilters({ reset: true });
    return true;
  } catch (error) {
    const hint = location.protocol === 'file:'
      ? '請以本機 HTTP 伺服器開啟，或部署到 GitHub Pages。'
      : '請稍後重新載入。';
    grid.innerHTML = `<p class="empty">無法載入書目資料（${escapeHtml(error.message)}）。${hint}</p>`;
    resultCount.textContent = '載入失敗';
    emptyState.hidden = true;
    return false;
  }
}

function renderStats() {
  const total = state.citations.length;
  const books = state.citations.filter((citation) => BOOK_TYPES.has(citation.type)).length;
  const categories = new Set();
  for (const citation of state.citations) {
    for (const name of categoryNames(citation)) categories.add(name);
  }
  $('#stat-total').textContent = total.toLocaleString('en-GB');
  $('#stat-books').textContent = books.toLocaleString('en-GB');
  $('#stat-papers').textContent = (total - books).toLocaleString('en-GB');
  $('#stat-categories').textContent = categories.size.toLocaleString('en-GB');
}

function renderCategoryOptions() {
  const counts = new Map();
  let unclassified = 0;
  for (const citation of state.citations) {
    const names = categoryNames(citation);
    if (!names.length) { unclassified += 1; continue; }
    for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
  }
  const options = [...counts.entries()]
    .sort((a, b) => collator.compare(a[0], b[0]))
    .map(([name, count]) => `<option value="name:${escapeHtml(name)}">${escapeHtml(name)} (${count})</option>`);
  if (unclassified) options.push(`<option value="__none__">未分類 (${unclassified})</option>`);
  $('#category-filter').innerHTML = `<option value="all">全部類別</option>${options.join('')}`;
  $('#category-filter').value = state.cat;
}

/* ---------------- filtering & rendering ---------------- */

function haystack(citation) {
  return [
    citation.title, citation.subtitle, citation.year, citation.publisher, citation.place,
    citation.journal, citation.volume, citation.issue, citation.pages, citation.doi,
    citation.isbn, citation.language, citation.abstract, citation.collection,
    authorText(citation), asArray(citation.editors).join(' '), asArray(citation.keywords).join(' '),
    categoryNames(citation).join(' '),
  ].join(' ').toLowerCase();
}

function matchesCategory(citation, value) {
  if (value === 'all') return true;
  const names = categoryNames(citation);
  if (value === '__none__') return names.length === 0;
  if (value.startsWith('name:')) return names.includes(value.slice(5));
  return asArray(citation.categories).includes(value);
}

function applyFilters({ reset = false, updateUrl = true } = {}) {
  if (!state.data) return;
  const query = state.q.trim().toLowerCase();
  state.filtered = state.citations.filter((citation) => {
    if (state.type !== 'all' && typeGroup(citation.type) !== state.type) return false;
    if (!matchesCategory(citation, state.cat)) return false;
    if (query && !haystack(citation).includes(query)) return false;
    return true;
  });
  sortFiltered();
  if (reset) {
    grid.innerHTML = '';
    state.shown = 0;
  }
  appendChunk();
  if (updateUrl) syncUrl();
}

function sortFiltered() {
  const list = state.filtered;
  if (state.sort === 'title') {
    list.sort((a, b) => collator.compare(a.title, b.title));
  } else if (state.sort === 'author') {
    list.sort((a, b) => collator.compare(firstAuthor(a), firstAuthor(b)));
  } else if (state.sort === 'year') {
    list.sort((a, b) => (Number(yearOf(b)) || 0) - (Number(yearOf(a)) || 0) || collator.compare(a.title, b.title));
  } else {
    list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
}

function appendChunk() {
  const total = state.filtered.length;
  const start = state.shown;
  const end = Math.min(start + PAGE_SIZE, total);
  if (start < end) {
    const fragment = document.createDocumentFragment();
    for (let index = start; index < end; index += 1) {
      fragment.appendChild(renderCard(state.filtered[index]));
    }
    grid.appendChild(fragment);
    state.shown = end;
  }
  const showing = state.shown;
  resultCount.textContent = total
    ? `${total.toLocaleString('en-GB')} 條書目 · 顯示 ${showing.toLocaleString('en-GB')}`
    : '沒有符合條件的書目';
  emptyState.hidden = total !== 0;
  loadMoreWrap.hidden = showing >= total || total === 0;
  loadNote.textContent = total ? `${showing.toLocaleString('en-GB')} / ${total.toLocaleString('en-GB')}` : '';
}

function citeComments(citation) {
  return asArray(citation.comments)
    .map((comment) => ({
      author: String(comment?.author || 'Wenxuan Xu'),
      body: String(comment?.body || '').trim(),
      createdAt: comment?.updatedAt || comment?.createdAt || '',
    }))
    .filter((comment) => comment.body);
}

function commentDate(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function renderCard(citation) {
  const card = document.createElement('article');
  card.className = 'cite-card';
  card.tabIndex = 0;
  card.dataset.id = citation.id;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `查看 ${citation.title}`);
  const names = categoryNames(citation);
  const visible = names.slice(0, 3);
  const extra = names.length - visible.length;
  const authors = authorText(citation);
  const commentCount = citeComments(citation).length;
  card.innerHTML = `
    <div class="cite-card-top">
      <span class="type-chip">${escapeHtml(typeLabel(citation.type))}</span>
      <span class="cite-top-right">
        ${commentCount ? `<span class="comment-chip">評論 ${commentCount}</span>` : ''}
        ${yearOf(citation) ? `<span class="cite-year">${escapeHtml(yearOf(citation))}</span>` : ''}
      </span>
    </div>
    <h3 class="cite-title">${escapeHtml(citation.title)}</h3>
    ${authors ? `<p class="cite-authors">${escapeHtml(authors)}</p>` : ''}
    <p class="cite-venue">${escapeHtml(venueLine(citation))}</p>
    ${visible.length ? `<div class="cite-chips">${visible.map((name) => `<span class="tag">${escapeHtml(name)}</span>`).join('')}${extra > 0 ? `<span class="tag">+${extra}</span>` : ''}</div>` : ''}
  `;
  const open = () => openDetail(citation.id);
  card.addEventListener('click', open);
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });
  return card;
}

/* ---------------- detail modal ---------------- */

function detailRow(label, value) {
  if (!value) return '';
  return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
}

function openDetail(id, { updateUrl = true } = {}) {
  const citation = state.citations.find((item) => item.id === id);
  if (!citation) return;
  state.openId = id;
  state.lastFocus = document.activeElement;
  const formatted = citationText(citation);
  const names = categoryNames(citation);
  const keywords = asArray(citation.keywords);
  const editors = asArray(citation.editors);
  const translators = asArray(citation.translators);
  const serial = [
    citation.volume ? `vol. ${citation.volume}` : '',
    citation.issue ? `no. ${citation.issue}` : '',
  ].filter(Boolean).join(', ');
  const notesHref = `${NOTES_URL}?citation=${encodeURIComponent(citation.id)}#comments`;
  const comments = citeComments(citation);

  const links = [];
  const citeUrl = safeUrl(citation.url);
  const archiveUrl = safeUrl(citation.archiveUrl);
  if (citation.doi) links.push(`<a class="btn" href="https://doi.org/${encodeURIComponent(citation.doi)}" target="_blank" rel="noopener">DOI ↗</a>`);
  if (citeUrl) links.push(`<a class="btn" href="${escapeHtml(citeUrl)}" target="_blank" rel="noopener">連結 ↗</a>`);
  if (archiveUrl) links.push(`<a class="btn" href="${escapeHtml(archiveUrl)}" target="_blank" rel="noopener">檔案 ↗</a>`);
  if (citation.museion?.published) links.push(`<a class="btn" href="https://museion.wenxuanxu.uk/" target="_blank" rel="noopener">Museion ↗</a>`);

  modalRoot.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="detail-title">
      <div class="modal-head">
        <div>
          <p class="modal-kicker">${escapeHtml(typeLabel(citation.type))}${yearOf(citation) ? ` · ${escapeHtml(yearOf(citation))}` : ''}</p>
          <h2 class="modal-title" id="detail-title">${escapeHtml(citation.title)}</h2>
        </div>
        <button class="modal-close" type="button" data-close aria-label="關閉">×</button>
      </div>
      <div class="modal-body">
        ${citation.subtitle ? `<p class="detail-subtitle">${escapeHtml(citation.subtitle)}</p>` : ''}
        ${authorText(citation) ? `<p class="detail-authors">${escapeHtml(authorText(citation))}</p>` : ''}
        ${translators.length ? `<p class="detail-authors">譯者：${escapeHtml(translators.join('、'))}</p>` : ''}
        ${editors.length ? `<p class="detail-authors">編者：${escapeHtml(editors.join('、'))}</p>` : ''}
        <p class="detail-venue">${escapeHtml(venueLine(citation))}</p>
        <div class="citation-box">${formatted.html}</div>
        <div class="citation-actions">
          <button class="btn" type="button" data-copy>複製 citation</button>
          ${links.join('')}
        </div>
        <dl class="detail-grid">
          ${detailRow('出版社', citation.publisher)}
          ${detailRow('出版地', citation.place)}
          ${detailRow('版次', citation.edition)}
          ${detailRow('期刊', citation.journal)}
          ${detailRow('卷 / 期', serial)}
          ${detailRow('頁碼', citation.pages)}
          ${detailRow('ISBN', citation.isbn)}
          ${detailRow('DOI', citation.doi)}
          ${detailRow('語言', citation.language)}
        </dl>
        ${citation.abstract ? `<div class="detail-section"><h3>摘要</h3><p>${escapeHtml(citation.abstract)}</p></div>` : ''}
        ${keywords.length ? `<div class="detail-section"><h3>關鍵詞</h3><div class="detail-chips">${keywords.map((keyword) => `<span class="tag">${escapeHtml(keyword)}</span>`).join('')}</div></div>` : ''}
        ${names.length ? `<div class="detail-section"><h3>類別</h3><div class="detail-chips">${names.map((name) => `<span class="tag">${escapeHtml(name)}</span>`).join('')}</div></div>` : ''}
        ${comments.length ? `<div class="detail-section detail-comments">
          <h3>評論 <span class="detail-count">${comments.length}</span></h3>
          ${comments.map((comment) => `
            <article class="detail-comment">
              <p class="detail-comment-meta">${escapeHtml(comment.author)}${commentDate(comment.createdAt) ? ` · ${escapeHtml(commentDate(comment.createdAt))}` : ''}</p>
              <p class="detail-comment-body">${escapeHtml(comment.body).replace(/\n/g, '<br>')}</p>
            </article>`).join('')}
          <a class="detail-comment-link" href="${notesHref}">在 Notes 閱讀與留言 <span aria-hidden="true">↗</span></a>
        </div>` : ''}
        <div class="notes-callout">
          <span>${comments.length ? `本條已有 ${comments.length} 條評論，與 Notes 雙向同步。` : '閱讀札記與評論不在本頁展示，統一發佈於 Notes。'}</span>
          <a href="${notesHref}">前往 Notes <span aria-hidden="true">↗</span></a>
        </div>
      </div>
    </div>`;
  modalRoot.hidden = false;
  document.body.style.overflow = 'hidden';
  const closeButton = modalRoot.querySelector('[data-close]');
  closeButton.addEventListener('click', closeDetail);
  modalRoot.querySelector('[data-copy]').addEventListener('click', () => copyText(formatted.text));
  document.removeEventListener('keydown', onModalKey);
  document.addEventListener('keydown', onModalKey);
  closeButton.focus({ preventScroll: true });
  if (updateUrl) syncUrl();
}

function onModalKey(event) {
  if (event.key === 'Escape') closeDetail();
}

function closeDetail({ updateUrl = true } = {}) {
  if (modalRoot.hidden) return;
  modalRoot.hidden = true;
  modalRoot.innerHTML = '';
  document.body.style.overflow = '';
  document.removeEventListener('keydown', onModalKey);
  state.openId = null;
  if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
    state.lastFocus.focus({ preventScroll: true });
  }
  state.lastFocus = null;
  if (updateUrl) syncUrl();
}

/* ---------------- URL state ---------------- */

function readUrlState() {
  const params = new URLSearchParams(location.search);
  const type = params.get('type');
  const sort = params.get('sort');
  state.q = params.get('q') || '';
  state.type = ['all', 'books', 'papers', 'other'].includes(type) ? type : 'all';
  state.cat = params.get('cat') || 'all';
  state.sort = ['updated', 'title', 'year', 'author'].includes(sort) ? sort : 'updated';
  const search = $('#search');
  const category = $('#category-filter');
  const sortSelect = $('#sort');
  if (search) search.value = state.q;
  if (category) category.value = state.cat;
  if (sortSelect) sortSelect.value = state.sort;
  document.querySelectorAll('.type-tabs .tab').forEach((tab) => {
    const active = tab.dataset.type === state.type;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  return params.get('id');
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.type !== 'all') params.set('type', state.type);
  if (state.cat !== 'all') params.set('cat', state.cat);
  if (state.sort !== 'updated') params.set('sort', state.sort);
  if (state.openId) params.set('id', state.openId);
  const query = params.toString();
  const next = `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
  history.replaceState(null, '', next);
}

/* ---------------- events ---------------- */

function bindEvents() {
  let searchTimer = 0;
  $('#search').addEventListener('input', (event) => {
    state.q = event.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applyFilters({ reset: true }), 120);
  });

  document.querySelectorAll('.type-tabs .tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.type = tab.dataset.type;
      document.querySelectorAll('.type-tabs .tab').forEach((item) => {
        const active = item === tab;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', String(active));
      });
      applyFilters({ reset: true });
    });
  });

  $('#category-filter').addEventListener('change', (event) => {
    state.cat = event.target.value;
    applyFilters({ reset: true });
  });

  $('#sort').addEventListener('change', (event) => {
    state.sort = event.target.value;
    applyFilters({ reset: true });
  });

  loadMoreButton.addEventListener('click', appendChunk);

  document.querySelector('[data-theme-toggle]').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('wxl-theme', next); } catch (error) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'light' ? '#f5efe2' : '#0a0a0c');
  });

  document.querySelectorAll('.main-nav a[href^="#"]').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.main-nav a').forEach((item) => item.classList.remove('is-active'));
      link.classList.add('is-active');
    });
  });

  window.addEventListener('popstate', () => {
    const openId = readUrlState();
    applyFilters({ reset: true, updateUrl: false });
    if (openId) openDetail(openId, { updateUrl: false });
    else closeDetail({ updateUrl: false });
  });

  modalRoot.addEventListener('click', (event) => {
    if (event.target === modalRoot) closeDetail();
  });
}

function boot() {
  $('#footer-year').textContent = String(new Date().getFullYear());
  const theme = document.documentElement.getAttribute('data-theme');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f5efe2' : '#0a0a0c');
  const openId = readUrlState();
  bindEvents();
  load().then((ok) => {
    if (!ok) return;
    if (state.cat !== 'all') $('#category-filter').value = state.cat;
    if (openId) openDetail(openId, { updateUrl: false });
  });
}

boot();
