(() => {
  'use strict';

  const STORAGE_KEY = 'tag_todo_widget_items_v1';
  const FILTER_ALL = 'ALL';
  const URGENT_TAG = '긴급';
  const SOON_DAYS = 7;
  const CRITICAL_DAYS = 3;
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  // 파스텔 톤 팔레트 (배경색, 텍스트색, 보더색)
  const PASTEL_PALETTE = [
    { bg: '#FFE4E6', text: '#9F1239', border: '#FECDD3' }, // Soft Rose
    { bg: '#DBEAFE', text: '#1E40AF', border: '#BFDBFE' }, // Pastel Blue
    { bg: '#DCFCE7', text: '#166534', border: '#BBF7D0' }, // Mint Green
    { bg: '#FEF3C7', text: '#92400E', border: '#FDE68A' }, // Warm Butter
    { bg: '#EDE9FE', text: '#5B21B6', border: '#DDD6FE' }, // Lavender
    { bg: '#FCE7F3', text: '#9D174D', border: '#FBCFE8' }, // Blossom Pink
    { bg: '#CCFBF1', text: '#115E59', border: '#99F6E4' }, // Aqua Mint
    { bg: '#FFEDD5', text: '#9A3412', border: '#FED7AA' }, // Peach
  ];

  /** @type {Array<{ id: string, text: string, tags: string[], dueDate: string | null, completed: boolean, createdAt: number }>} */
  let todos = [];
  let activeFilter = FILTER_ALL;
  let lastDateKey = '';

  // DOM Elements
  const todoForm = document.getElementById('todo-form');
  const todoInput = document.getElementById('todo-input');
  const tagInput = document.getElementById('tag-input');
  const dueDateInput = document.getElementById('due-date-input');
  const duePreview = document.getElementById('due-preview');
  const formFeedback = document.getElementById('form-feedback');
  const filterBar = document.getElementById('filter-bar');
  const filterStatus = document.getElementById('filter-status');
  const todoList = document.getElementById('todo-list');
  const emptyState = document.getElementById('empty-state');
  const emptyTitle = document.getElementById('empty-title');
  const emptyDesc = document.getElementById('empty-desc');
  const taskSummary = document.getElementById('task-summary');

  /**
   * YYYY-MM-DD 형식 문자열을 로컬 자정 Date로 파싱
   * @param {string | null | undefined} dateStr
   * @returns {{ date: Date, normalized: string } | null}
   */
  function parseLocalDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(year, month - 1, day);

    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return null;
    }

    return { date: parsed, normalized: `${match[1]}-${match[2]}-${match[3]}` };
  }

  /**
   * 오늘 날짜 키 (YYYY-MM-DD)
   */
  function getTodayDateKey(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /**
   * 마감일까지 남은 일수 계산 (로컬 날짜 자정 기준)
   * @param {string | null | undefined} dateStr
   * @param {Date} now
   * @returns {number | null}
   */
  function getDaysRemaining(dateStr, now = new Date()) {
    const parsed = parseLocalDate(dateStr);
    if (!parsed) return null;
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((parsed.date.getTime() - todayMidnight.getTime()) / MS_PER_DAY);
  }

  /**
   * 남은 일수에 따른 상태 및 강조 문구 반환
   * - 3일 이하: 진한 붉은색, "N일 남음!!!"
   * - 7일 이하: 살짝 연한 붉은색, "N일 남음!"
   * - 8일 이상: 기본 스타일, "N일 남음"
   * @param {string | null | undefined} dateStr
   * @param {Date} now
   */
  function getDueStatus(dateStr, now = new Date()) {
    const days = getDaysRemaining(dateStr, now);
    if (days === null) return null;

    if (days <= CRITICAL_DAYS) {
      return {
        days,
        level: 'urgent',
        label: days >= 0 ? `${days}일 남음!!!` : `${Math.abs(days)}일 지남!!!`,
        isUrgent: true,
      };
    }

    if (days <= SOON_DAYS) {
      return {
        days,
        level: 'soon',
        label: `${days}일 남음!`,
        isUrgent: true,
      };
    }

    return {
      days,
      level: 'normal',
      label: `${days}일 남음`,
      isUrgent: false,
    };
  }

  /**
   * 7일 이하 남은 일정에 '긴급' 태그 자동 부여
   * @param {string[]} tags
   * @param {string | null} dueDate
   * @param {Date} now
   * @returns {string[]}
   */
  function applyAutoUrgentTag(tags, dueDate, now = new Date()) {
    const status = getDueStatus(dueDate, now);
    if (status && status.isUrgent && !tags.includes(URGENT_TAG)) {
      return [...tags, URGENT_TAG];
    }
    return tags;
  }

  /**
   * 전체 목록을 순회하며 7일 이하 일정에 '긴급' 태그 동기화
   */
  function syncAllUrgentTags(now = new Date()) {
    let changed = false;
    todos = todos.map((todo) => {
      const nextTags = applyAutoUrgentTag(todo.tags, todo.dueDate, now);
      if (nextTags !== todo.tags) {
        changed = true;
        return { ...todo, tags: nextTags };
      }
      return todo;
    });
    if (changed) {
      saveTodos();
    }
    return changed;
  }

  /**
   * 쉼표(,) 기준 태그 문자열을 정규화하여 중복 없는 배열로 변환
   * 예: "학교, #긴급, 학교 " -> ["학교", "긴급"]
   * @param {string} rawTags
   * @returns {string[]}
   */
  function parseTags(rawTags) {
    if (!rawTags || typeof rawTags !== 'string') return [];
    const seen = new Set();
    const result = [];

    for (const token of rawTags.split(',')) {
      const cleaned = token.trim().replace(/^#+/, '').trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        result.push(cleaned);
      }
    }
    return result;
  }

  /**
   * 태그 이름에 따라 일관된 파스텔 컬러 반환
   * @param {string} tag
   */
  function getTagColor(tag) {
    let hash = 0;
    for (let i = 0; i < tag.length; i += 1) {
      hash = (hash * 31 + tag.charCodeAt(i)) >>> 0;
    }
    return PASTEL_PALETTE[hash % PASTEL_PALETTE.length];
  }

  /**
   * 스타일 객체를 버튼/배지 엘리먼트에 적용
   * @param {HTMLElement} el
   * @param {string} tag
   */
  function applyPastelStyle(el, tag) {
    const palette = getTagColor(tag);
    el.style.backgroundColor = palette.bg;
    el.style.color = palette.text;
    el.style.borderColor = palette.border;
  }

  /**
   * localStorage에서 할 일 목록 불러오기
   */
  function loadTodos() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      return parsed
        .filter((item) => item && typeof item.text === 'string')
        .map((item) => {
          const parsedDate = parseLocalDate(item.dueDate);
          const dueDate = parsedDate ? parsedDate.normalized : null;
          const baseTags = Array.isArray(item.tags) ? parseTags(item.tags.join(',')) : [];
          return {
            id: String(item.id || generateId()),
            text: item.text.trim(),
            tags: applyAutoUrgentTag(baseTags, dueDate),
            dueDate,
            completed: Boolean(item.completed),
            createdAt: Number(item.createdAt) || Date.now(),
          };
        })
        .filter((item) => item.text.length > 0);
    } catch {
      return [];
    }
  }

  /**
   * localStorage에 할 일 목록 저장
   */
  function saveTodos() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    } catch {
      // 스토리지 접근이 제한된 환경에서는 조용히 무시
    }
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  /**
   * 전체 할 일에서 중복 없는 태그 목록 및 개수 집계
   * @returns {Array<{ name: string, count: number }>}
   */
  function getUniqueTags() {
    const tagCounts = new Map();
    for (const todo of todos) {
      for (const tag of todo.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }
    }
    return Array.from(tagCounts.entries()).map(([name, count]) => ({ name, count }));
  }

  /**
   * 현재 필터 조건에 맞는 할 일 목록 반환
   */
  function getFilteredTodos() {
    if (activeFilter === FILTER_ALL) {
      return todos;
    }
    return todos.filter((todo) => todo.tags.includes(activeFilter));
  }

  /**
   * 할 일 추가
   * @param {string} text
   * @param {string} rawTags
   * @param {string} rawDueDate
   */
  function addTodo(text, rawTags, rawDueDate) {
    const trimmedText = text.trim();
    if (!trimmedText) {
      showValidationError('할 일 내용을 입력해 주세요.');
      return false;
    }

    const parsedDate = parseLocalDate(rawDueDate);
    const dueDate = parsedDate ? parsedDate.normalized : null;
    const tags = applyAutoUrgentTag(parseTags(rawTags), dueDate);

    const newTodo = {
      id: generateId(),
      text: trimmedText,
      tags,
      dueDate,
      completed: false,
      createdAt: Date.now(),
    };

    todos.unshift(newTodo);
    saveTodos();
    render();
    return true;
  }

  /**
   * 완료 상태 토글
   * @param {string} id
   */
  function toggleTodo(id) {
    todos = todos.map((todo) =>
      todo.id === id ? { ...todo, completed: !todo.completed } : todo
    );
    saveTodos();
    render();
  }

  /**
   * 할 일 삭제
   * @param {string} id
   */
  function deleteTodo(id) {
    todos = todos.filter((todo) => todo.id !== id);
    saveTodos();
    render();
  }

  /**
   * 필터 선택 변경
   * @param {string} tag
   */
  function setFilter(tag) {
    activeFilter = tag;
    render();
  }

  function showValidationError(message) {
    formFeedback.textContent = message;
    todoInput.classList.add('is-invalid');
    todoInput.focus();
  }

  function clearValidationError() {
    formFeedback.textContent = '';
    todoInput.classList.remove('is-invalid');
  }

  /**
   * 상단 요약(전체 / 완료 개수) 렌더링
   */
  function renderSummary() {
    const totalCount = todos.length;
    const completedCount = todos.filter((todo) => todo.completed).length;

    taskSummary.innerHTML = '';

    const totalPill = document.createElement('span');
    totalPill.className = 'summary-pill';
    totalPill.textContent = `전체 ${totalCount}`;

    const donePill = document.createElement('span');
    donePill.className = 'summary-pill summary-pill--done';
    donePill.textContent = `완료 ${completedCount}`;

    taskSummary.append(totalPill, donePill);
  }

  /**
   * 상단 필터 버튼 영역 렌더링
   */
  function renderFilters() {
    const uniqueTags = getUniqueTags();

    // 현재 선택된 태그가 삭제 등으로 사라졌다면 '전체(All)'로 복귀
    if (
      activeFilter !== FILTER_ALL &&
      !uniqueTags.some((tag) => tag.name === activeFilter)
    ) {
      activeFilter = FILTER_ALL;
    }

    filterBar.innerHTML = '';

    // '전체(All)' 버튼
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `filter-btn filter-btn--all${activeFilter === FILTER_ALL ? ' is-active' : ''}`;
    allBtn.dataset.filter = FILTER_ALL;
    allBtn.setAttribute('aria-pressed', String(activeFilter === FILTER_ALL));
    allBtn.append(document.createTextNode('전체(All)'));

    const allCount = document.createElement('span');
    allCount.className = 'filter-count';
    allCount.textContent = String(todos.length);
    allBtn.append(allCount);

    filterBar.append(allBtn);

    // 동적 태그 버튼들
    for (const { name, count } of uniqueTags) {
      const isActive = activeFilter === name;
      const tagBtn = document.createElement('button');
      tagBtn.type = 'button';
      tagBtn.className = `filter-btn filter-btn--tag${isActive ? ' is-active' : ''}`;
      tagBtn.dataset.filter = name;
      tagBtn.setAttribute('aria-pressed', String(isActive));
      applyPastelStyle(tagBtn, name);

      tagBtn.append(document.createTextNode(`#${name}`));

      const countSpan = document.createElement('span');
      countSpan.className = 'filter-count';
      countSpan.textContent = String(count);
      tagBtn.append(countSpan);

      filterBar.append(tagBtn);
    }

    filterStatus.textContent =
      activeFilter === FILTER_ALL ? '전체 보기' : `#${activeFilter} 필터 적용 중`;
  }

  /**
   * 삭제 버튼용 SVG 아이콘 생성
   */
  function createDeleteIcon() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const paths = [
      'M3 6h18',
      'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2',
      'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
      'M10 11v6',
      'M14 11v6',
    ];

    for (const d of paths) {
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }

    return svg;
  }

  /**
   * 남은 일수 배지 DOM 생성
   * @param {{ level: string, label: string }} status
   */
  function createDueBadge(status) {
    const badge = document.createElement('span');
    badge.className = `due-badge due-badge--${status.level}`;
    badge.textContent = status.label;
    return badge;
  }

  /**
   * 입력창 마감일 실시간 미리보기 갱신
   */
  function renderDuePreview() {
    if (!duePreview || !dueDateInput) return;
    const parsed = parseLocalDate(dueDateInput.value);
    if (!parsed) {
      duePreview.hidden = true;
      duePreview.innerHTML = '';
      return;
    }

    const status = getDueStatus(parsed.normalized);
    duePreview.hidden = false;
    duePreview.innerHTML = '';
    duePreview.append(
      document.createTextNode(`마감일 ${parsed.normalized} · `),
      createDueBadge(status)
    );

    if (status.isUrgent) {
      duePreview.append(
        document.createTextNode(" (7일 이하 일정으로 '긴급' 태그가 자동 추가됩니다)")
      );
    }
  }

  /**
   * 단일 할 일 카드 DOM 생성
   * @param {{ id: string, text: string, tags: string[], dueDate: string | null, completed: boolean }} todo
   */
  function createTodoCard(todo) {
    const li = document.createElement('li');
    li.className = `todo-card${todo.completed ? ' is-completed' : ''}`;
    li.dataset.id = todo.id;

    // 좌측: 할 일 텍스트 + 마감 정보 + 태그 배지
    const content = document.createElement('div');
    content.className = 'todo-content';

    const textEl = document.createElement('p');
    textEl.className = 'todo-text';
    textEl.textContent = todo.text;
    content.append(textEl);

    const dueStatus = getDueStatus(todo.dueDate);
    if (todo.dueDate && dueStatus) {
      const meta = document.createElement('div');
      meta.className = 'todo-meta';

      const dateText = document.createElement('span');
      dateText.className = 'due-date-text';
      dateText.textContent = `마감 ${todo.dueDate}`;

      meta.append(dateText, createDueBadge(dueStatus));
      content.append(meta);
    }

    if (todo.tags.length > 0) {
      const tagsWrap = document.createElement('div');
      tagsWrap.className = 'todo-tags';

      for (const tag of todo.tags) {
        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = 'tag-badge';
        badge.dataset.tag = tag;
        badge.textContent = `#${tag}`;
        badge.title = `#${tag} 태그로 필터링`;
        applyPastelStyle(badge, tag);
        tagsWrap.append(badge);
      }

      content.append(tagsWrap);
    }

    // 우측: 완료 체크박스 + 삭제 버튼
    const actions = document.createElement('div');
    actions.className = 'todo-actions';

    const checkboxLabel = document.createElement('label');
    checkboxLabel.className = 'checkbox-wrapper';
    checkboxLabel.title = todo.completed ? '완료 취소' : '완료 표시';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'todo-checkbox';
    checkbox.checked = todo.completed;
    checkbox.setAttribute('aria-label', `${todo.text} 완료 표시`);
    checkboxLabel.append(checkbox);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn-delete';
    deleteBtn.setAttribute('aria-label', `${todo.text} 삭제`);
    deleteBtn.title = '삭제';
    deleteBtn.append(createDeleteIcon());

    actions.append(checkboxLabel, deleteBtn);
    li.append(content, actions);

    return li;
  }

  /**
   * 할 일 목록 및 빈 상태 렌더링
   */
  function renderTodoList() {
    const filteredTodos = getFilteredTodos();
    todoList.innerHTML = '';

    if (filteredTodos.length === 0) {
      emptyState.hidden = false;
      if (todos.length === 0) {
        emptyTitle.textContent = '등록된 할 일이 없습니다.';
        emptyDesc.textContent = '위 입력창에 할 일과 태그를 추가해 보세요.';
      } else {
        emptyTitle.textContent = `#${activeFilter} 태그에 해당하는 할 일이 없습니다.`;
        emptyDesc.textContent = "상단의 '전체(All)' 버튼을 눌러 전체 목록을 확인할 수 있습니다.";
      }
      return;
    }

    emptyState.hidden = true;
    const fragment = document.createDocumentFragment();
    for (const todo of filteredTodos) {
      fragment.append(createTodoCard(todo));
    }
    todoList.append(fragment);
  }

  function render() {
    renderSummary();
    renderFilters();
    renderTodoList();
  }

  // Event Listeners
  todoForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const added = addTodo(todoInput.value, tagInput.value, dueDateInput.value);
    if (added) {
      clearValidationError();
      todoInput.value = '';
      tagInput.value = '';
      dueDateInput.value = '';
      renderDuePreview();
      todoInput.focus();
    }
  });

  todoInput.addEventListener('input', () => {
    if (todoInput.value.trim().length > 0) {
      clearValidationError();
    }
  });

  dueDateInput.addEventListener('input', renderDuePreview);
  dueDateInput.addEventListener('change', renderDuePreview);

  filterBar.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-filter]');
    if (!btn) return;
    setFilter(btn.dataset.filter || FILTER_ALL);
  });

  todoList.addEventListener('click', (event) => {
    const target = event.target;
    const card = target.closest('.todo-card');
    if (!card) return;
    const id = card.dataset.id;

    // 카드 내 태그 배지 클릭 시 해당 태그로 필터링
    const tagBadge = target.closest('.tag-badge');
    if (tagBadge && tagBadge.dataset.tag) {
      setFilter(tagBadge.dataset.tag);
      return;
    }

    // 삭제 버튼 클릭
    if (target.closest('.btn-delete')) {
      deleteTodo(id);
    }
  });

  todoList.addEventListener('change', (event) => {
    const checkbox = event.target.closest('.todo-checkbox');
    if (!checkbox) return;
    const card = checkbox.closest('.todo-card');
    if (!card) return;
    toggleTodo(card.dataset.id);
  });

  /**
   * 날짜 변경 감지 및 실시간 D-day / 자동 '긴급' 태그 갱신
   */
  function refreshRealtimeDueStatus() {
    const now = new Date();
    const currentDateKey = getTodayDateKey(now);
    const urgentChanged = syncAllUrgentTags(now);

    if (currentDateKey !== lastDateKey || urgentChanged) {
      lastDateKey = currentDateKey;
      render();
      renderDuePreview();
    }
  }

  // Initialize
  todos = loadTodos();
  lastDateKey = getTodayDateKey();
  syncAllUrgentTags();
  render();
  renderDuePreview();

  // 자정 경과 등 실시간 날짜 변화를 30초 간격 및 탭 포커스 시 반영
  if (typeof setInterval === 'function') {
    setInterval(refreshRealtimeDueStatus, 30000);
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshRealtimeDueStatus();
      }
    });
  }
})();
