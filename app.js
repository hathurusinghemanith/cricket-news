{
  const PAGE = 24, SCORES = matchMedia('(max-width: 600px)').matches ? 4 : 8;
  const $ = id => document.getElementById(id);
  // Feed text is untrusted: escape it, and only allow https links
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const url = s => /^https:\/\//i.test(s || '') ? esc(s) : '';

  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('saved-stories')) || []; } catch {}
  let view = 'All', query = '', shown = PAGE, allScores = false;

  const ago = iso => {
    const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    if (min < 1440) return `${Math.floor(min / 60)} hr ago`;
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const isSaved = id => saved.some(s => s.id === id);

  const card = (s, lead) => {
    const h = lead ? 'h2' : 'h3';
    const pic = url(s.image) ? `<img class="pic" src="${url(s.image)}" alt="" ${lead ? '' : 'loading="lazy"'}>` : '<div class="pic"></div>';
    const title = `<${h}><a href="${url(s.link)}" target="_blank" rel="noopener">${esc(s.title)}</a></${h}>`;
    const rest = `${title}<p>${esc(s.text)}</p><div class="meta"><span>${esc(s.source)}, ${ago(s.date)}</span>
      <button class="save" type="button" data-id="${esc(s.id)}" aria-pressed="${isSaved(s.id)}">${isSaved(s.id) ? 'Saved' : 'Save'}</button></div>`;
    return lead ? `<article class="lead">${pic}<div class="body">${rest}</div></article>`
                : `<article class="story">${pic}${rest}</article>`;
  };

  const renderTeams = () => {
    const names = ['All', ...(window.NEWS?.teams || []), 'Saved'];
    $('teams').innerHTML = names.map(t =>
      `<button type="button" data-team="${esc(t)}" aria-pressed="${t === view}">${t === 'All' ? 'Top stories' : esc(t)}</button>`).join('');
  };

  // "India 191/8  v Sri Lanka 135/6 *"  (the star marks the side batting)
  const side = text => {
    const m = text.trim().match(/^(.*?)(?:\s+(\d.*?))?\s*(\*)?$/);
    return { name: m[1], score: (m[2] || '').replace(/\/10\b/g, ''), batting: !!m[3] };
  };

  const renderScores = () => {
    const teams = window.NEWS?.teams || [];
    const national = m => m.sides.every(s => teams.some(t => s.name.startsWith(t)));
    let list = (window.NEWS?.scores || []).map(m => ({ link: m.link, sides: m.title.split(/\s+v\s+/).map(side) }));
    if (teams.includes(view)) list = list.filter(m => m.sides.some(s => s.name.startsWith(view)));
    list = [...list.filter(national), ...list.filter(m => !national(m))];
    $('scores-section').hidden = !list.length || view === 'Saved';
    $('scores').innerHTML = list.slice(0, allScores ? undefined : SCORES).map(m =>
      `<a class="match" href="${url(m.link)}" target="_blank" rel="noopener">${m.sides.map(s =>
        `<span${s.batting ? ' class="batting"' : ''}>${esc(s.name)}<b>${esc(s.score)}${s.batting ? '*' : ''}</b></span>`).join('')}</a>`).join('');
    $('scores-more').hidden = list.length <= SCORES;
    $('scores-more').textContent = allScores ? 'Show fewer' : `Show all ${list.length} matches`;
  };

  const renderNews = () => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    let list = view === 'Saved' ? saved : (window.NEWS?.stories || []);
    if (view !== 'All' && view !== 'Saved') list = list.filter(s => (s.teams || []).includes(view));
    if (words.length) list = list.filter(s => {
      const text = `${s.title} ${s.text} ${(s.teams || []).join(' ')}`.toLowerCase();
      return words.every(w => text.includes(w));
    });
    const place = { All: 'Top stories', Saved: 'Saved stories' }[view] || `${view} news`;
    $('heading').textContent = query ? `${place}: “${query}”` : place;

    const useLead = view !== 'Saved' && !query && list.length > 0;
    $('lead').innerHTML = useLead ? card(list[0], true) : '';
    const rest = useLead ? list.slice(1) : list;
    $('grid').innerHTML = rest.slice(0, shown).map(s => card(s)).join('');
    $('more').hidden = rest.length <= shown;
    $('empty').hidden = list.length > 0;
    $('empty').textContent = !window.NEWS ? 'No news yet. Open “Start Website.bat” to download the latest stories.'
      : query ? 'No stories match your search. Try a shorter word or another team.'
      : view === 'Saved' ? 'Nothing saved yet. Press Save on any story to keep it here.'
      : 'No recent stories for this team.';
    $('updated').textContent = window.NEWS ? `Updated ${ago(window.NEWS.updated)}` : '';
  };

  const render = () => { renderTeams(); renderScores(); renderNews(); };

  const go = team => {
    view = team; shown = PAGE; allScores = false; query = ''; $('search').value = '';
    render();
    document.querySelector('#teams [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };

  $('teams').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) go(b.dataset.team);
  });
  $('home').addEventListener('click', e => { e.preventDefault(); go('All'); scrollTo(0, 0); });
  $('search').addEventListener('input', e => { query = e.target.value.trim(); shown = PAGE; renderNews(); });
  $('search-form').addEventListener('submit', e => { e.preventDefault(); $('news').scrollIntoView(); });
  $('more').addEventListener('click', () => { shown += PAGE; renderNews(); });
  $('scores-more').addEventListener('click', () => { allScores = !allScores; renderScores(); });
  $('news').addEventListener('click', e => {
    const b = e.target.closest('.save');
    if (!b) return;
    const id = b.dataset.id;
    if (isSaved(id)) saved = saved.filter(s => s.id !== id);
    else {
      const story = window.NEWS?.stories.find(s => s.id === id);
      if (story) saved = [story, ...saved];
    }
    try { localStorage.setItem('saved-stories', JSON.stringify(saved)); } catch {}
    if (view === 'Saved') renderNews();
    else { b.setAttribute('aria-pressed', isSaved(id)); b.textContent = isSaved(id) ? 'Saved' : 'Save'; }
  });
  // A photo that fails to load leaves a plain colour block
  document.addEventListener('error', e => {
    if (e.target.matches?.('img.pic')) e.target.replaceWith(Object.assign(document.createElement('div'), { className: 'pic' }));
  }, true);

  // Pick up new data written by the updater, without reloading the page
  setInterval(() => {
    const before = window.NEWS?.updated;
    const s = document.createElement('script');
    s.src = `data/news.js?t=${Date.now()}`;
    s.onload = () => { s.remove(); if (window.NEWS?.updated !== before) render(); else if (window.NEWS) $('updated').textContent = `Updated ${ago(window.NEWS.updated)}`; };
    s.onerror = () => s.remove();
    document.head.append(s);
  }, 60000);

  render();
}
