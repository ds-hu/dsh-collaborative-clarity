window.__ModuleLoader__.load({
  id: '@ds-hu/dsh-collaborative-clarity',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const KIND = 'clarity'
    const TAB_ID = 'dsh-collaborative-clarity'
    const NS = 'collaborativeClarity'
    const API = '/clarity/api'
    // The host's fenced, read-only history read. Document-relative on purpose —
    // no leading slash — because the tab is served under the GUI's own root, and
    // the same-origin cookie rides along without asking the transport for it.
    const HISTORY_ROUTE = 'api/clarity.history'
    // A settlement is written to the log a moment after the result exists, and an
    // SSE burst can carry several in one tick. One read per quiet window keeps a
    // busy conversation from turning every event into a corpus walk, while the
    // first screen still reads at once (the effect below, no debounce there).
    const HISTORY_DEBOUNCE = 250

    const HAIRLINE = '0.5px solid var(--dsw-alias-border-l2)'
    const MUTED = 'var(--dsw-alias-label-tertiary)'
    const ERROR = 'var(--dsw-alias-state-error-primary)'
    const BRAND = 'var(--dsw-alias-brand-primary, var(--dsw-alias-label-primary))'
    const FONT = 'var(--dsw-font-family, ui-sans-serif, system-ui, "Segoe UI", sans-serif)'
    const MONO = 'var(--ds-font-family-code, ui-monospace, Consolas, monospace)'

    // Everything the panel needs from CSS is interaction and time: hover, focus,
    // press, the entrance, and the one curve they share. None of it fits an inline
    // style object, so it lives in one stylesheet injected once. Round 0028 settled
    // the law: a new round rises into place, every other animation is a reply to
    // something the user did.
    //
    // The sheet reaches the whole page for as long as the plugin is applied, so every
    // selector is prefixed and every rule but the scope itself is scoped: a `.row` or
    // a `rise` of someone else's must never be touched by it.
    const STYLE_ID = 'clarity-motion'
    const STYLE_RULES = `
.clarity-scope{--clarity-d1:90ms;--clarity-d2:150ms;--clarity-d3:240ms;--clarity-ease:cubic-bezier(.2,0,0,1)}
@media (prefers-reduced-motion:reduce){.clarity-scope{--clarity-d1:1ms;--clarity-d2:1ms;--clarity-d3:1ms}}

/* One timing law for every control in the panel. */
.clarity-scope button,.clarity-scope input,.clarity-scope textarea,.clarity-scope select{
  transition:background-color var(--clarity-d1) var(--clarity-ease),border-color var(--clarity-d1) var(--clarity-ease),color var(--clarity-d1) var(--clarity-ease),box-shadow var(--clarity-d2) var(--clarity-ease),opacity var(--clarity-d2) var(--clarity-ease),transform var(--clarity-d1) var(--clarity-ease)}
.clarity-scope button:active:not(:disabled){transform:scale(.996)}
.clarity-scope button:focus-visible,.clarity-scope [role=button]:focus-visible{outline:1px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
/* A cell sits inside a clipped frame, so an outline would be cut off: the ring moves
   inside the cell instead. */
.clarity-scope .clarity-seg button:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.clarity-scope input:focus,.clarity-scope textarea:focus{outline:none;border-color:var(--dsw-alias-border-l4)!important;box-shadow:0 0 0 1px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
@media (hover:hover){
  /* An inset wash, not a background: it lands on any button whatever its own fill
     is, and never has to beat an inline style to be seen. */
  .clarity-scope button:hover:not(:disabled){box-shadow:inset 0 0 0 999px var(--dsw-alias-interactive-bg-hover)}
  .clarity-scope button[data-tone='primary']:hover:not(:disabled){box-shadow:none;opacity:.92}
}

/* The variant card: the selected one lifts, and the radio settles into it. */
.clarity-scope .clarity-card{transition:border-color var(--clarity-d2) var(--clarity-ease),box-shadow var(--clarity-d3) var(--clarity-ease),transform var(--clarity-d3) var(--clarity-ease)}
.clarity-scope .clarity-card[aria-pressed='true']{border-color:var(--dsw-alias-label-primary)!important;box-shadow:inset 0 0 0 1px var(--dsw-alias-label-primary),0 2px 10px -4px rgb(0 0 0 / 30%);transform:translateY(-1px)}
@media (hover:hover){.clarity-scope .clarity-card:hover:not([aria-pressed='true']){border-color:var(--dsw-alias-border-l4)}}
.clarity-scope .clarity-vhead{transition:background-color var(--clarity-d2) var(--clarity-ease)}
.clarity-scope .clarity-card[aria-pressed='true'] .clarity-vhead{background:var(--dsw-alias-bg-layer-2)}
.clarity-scope .clarity-card[aria-pressed='true'] .clarity-radio{animation:clarity-pop var(--clarity-d3) var(--clarity-ease) both}
@keyframes clarity-pop{from{transform:scale(.55);opacity:.35}to{transform:scale(1);opacity:1}}

/* The entrance: once per round, in reading order. The root carries the key and the
   class together, so a re-render does not replay it and a new round does. */
@keyframes clarity-rise{from{opacity:0;translate:0 6px}to{opacity:1;translate:0 0}}
.clarity-scope.clarity-arrival > *{animation:clarity-rise var(--clarity-d3) var(--clarity-ease) both}
.clarity-scope.clarity-arrival > *:nth-child(2){animation-delay:40ms}
.clarity-scope.clarity-arrival > *:nth-child(3){animation-delay:80ms}
.clarity-scope.clarity-arrival > *:nth-child(4){animation-delay:120ms}
.clarity-scope.clarity-arrival > *:nth-child(n+5){animation-delay:160ms}

/* Sending: the verb you pressed is the only thing that says so, and it says it in
   its own letters — a band of lighter ink travels through the word. Nothing is
   added to the row and nothing is taken away, so no press can change its width.
   Round 0029's rule: the width a verdict bar has at rest is the width it keeps. */
@supports (color:color-mix(in srgb,red 50%,blue)){
  .clarity-scope button[data-busy='true'] .clarity-verb-label{display:inline-block;background-image:linear-gradient(90deg,currentColor 0 34%,color-mix(in srgb,currentColor 58%,var(--dsw-alias-bg-base)) 50%,currentColor 66% 100%);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:clarity-sweep 1.4s linear infinite}
}
/* Without color-mix the trough would be a hole through the glyph, so the label
   falls back to a plain fade instead of going invisible. */
@supports not (color:color-mix(in srgb,red 50%,blue)){
  .clarity-scope button[data-busy='true'] .clarity-verb-label{animation:clarity-fade 1.4s ease-in-out infinite}
}
@keyframes clarity-sweep{from{background-position:130% 0}to{background-position:-30% 0}}
@keyframes clarity-fade{50%{opacity:.55}}

/* A comment that has just been added arrives without shoving the list. */
@keyframes clarity-in{from{opacity:0;translate:0 4px}to{opacity:1;translate:0 0}}
.clarity-scope .clarity-row[data-new='true']{animation:clarity-in var(--clarity-d3) var(--clarity-ease) both}

@media (prefers-reduced-motion:reduce){
  .clarity-scope.clarity-arrival > *{animation:none}
  .clarity-scope .clarity-card[aria-pressed='true']{transform:none}
  .clarity-scope .clarity-card[aria-pressed='true'] .clarity-radio{animation:none}
  .clarity-scope .clarity-row[data-new='true']{animation:none}
  .clarity-scope button:active:not(:disabled){transform:none}
  .clarity-scope button[data-busy='true'] .clarity-verb-label{animation:none;background:none;-webkit-text-fill-color:currentColor;opacity:.55}
}`

    /**
     * Put the motion stylesheet in the document once.
     *
     * The owner count lives on the node, not in this module: a hot reload evaluates a
     * fresh bundle, so a module-level counter would let the old instance's disposer
     * remove the sheet the new one is already using. Two instances, one node, one
     * count — the last one out takes it.
     * @returns {(() => void)|undefined} a disposer, or nothing outside a browser.
     */
    function ensureStyle() {
      if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return undefined
      if (!document.head || typeof document.head.appendChild !== 'function') return undefined
      let style = document.getElementById(STYLE_ID)
      if (!style) {
        style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = STYLE_RULES
        document.head.appendChild(style)
      }
      const node = style
      // A hot reload hands this function the previous bundle's node, whose rules are a
      // version behind: the sheet is shared, its content is refreshed on every apply.
      if (node.textContent !== STYLE_RULES) node.textContent = STYLE_RULES
      node.__clarityUsers = (Number(node.__clarityUsers) || 0) + 1
      let released = false
      return () => {
        if (released) return
        released = true
        node.__clarityUsers = Math.max(0, (Number(node.__clarityUsers) || 1) - 1)
        if (node.__clarityUsers > 0) return
        try {
          node.remove()
        } catch {
          // A document torn down first needs no cleanup.
        }
      }
    }

    /** Whether the system asks for no motion, so a scripted scroll can obey too. */
    function prefersReducedMotion() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
      } catch {
        return false
      }
    }

    // Every string the panel draws lives here, so a language switch never has to
    // hunt through a render function. `en` is the baseline: `ctx.locale` requires
    // it, and it is what shows when the locale service is absent.
    const MESSAGES = {
      en: {
        'header.realTest': 'Real test',
        'header.decision': 'Decision',
        'header.candidate': 'Version: ',
        'header.fromSubagent': 'From a subagent',
        'advice.why': 'why',
        'advice.recommended': 'Recommended',
        'advice.cost': 'cost',
        'fidelity.real': 'real',
        'fidelity.mocked': 'mock',
        'fidelity.omitted': 'omit',
        'anchor.variant': 'Whole variant',
        'comment.empty': 'Write a comment first.',
        'comment.chooseVariant': 'Choose a variant first.',
        'comment.needsText': 'A revision or rejection needs a comment or a note.',
        'annotate.on': 'Annotating',
        'annotate.off': 'Annotate',
        'annotate.anchored': 'Anchored: {anchor}. Interaction is unlocked; press Annotate to pick another.',
        'annotate.hint': 'Click an element, drag-select text, or click a code line in either card.',
        'annotate.offHint': 'Comment on the whole variant, or turn on Annotate.',
        'comments.title': 'Comments',
        'comments.commentingOn': 'Commenting on',
        'comments.clear': 'Clear',
        'comments.emptyAnchored': 'Write the comment that belongs at that spot.',
        'comments.showSpot': 'Show this spot in the artifact',
        'comments.remove': 'Remove comment',
        'comments.edit': 'Edit',
        'comments.save': 'Save',
        'comments.cancelEdit': 'Cancel',
        'comments.onVariant': 'Comment on variant',
        'anchor.whole': 'Whole variant',
        'anchor.element': 'Element · {text}',
        'anchor.text': '“{quote}”',
        'anchor.line': 'Line {line}',
        'anchor.lines': 'Lines {start}–{end}',
        'anchor.other': 'Anchor',
        'composer.placeholderAnchored': 'What should change here? (Ctrl+Enter adds)',
        'composer.placeholder': 'What should change? (Ctrl+Enter adds)',
        'composer.add': 'Add',
        'note.label': 'Note to the agent (optional)',
        'note.placeholder': 'One sentence the agent should carry into the implementation.',
        'action.accept': 'Accept',
        'action.revise': 'Revise',
        'action.rejectAll': 'Reject {variants}',
        'action.cancel': 'Cancel this round',
        'test.preconditions': 'Preconditions',
        'test.steps': 'Steps',
        'test.expected': 'Expected',
        'test.failure': 'Failure signature',
        'test.rollback': 'Rollback',
        'test.prepared': 'Prepared ',
        'test.noPrepared': 'No prepared build recorded.',
        'test.run': 'Command: ',
        'test.copied': 'Copied',
        'test.copy': 'Copy',
        'test.ready': 'I’m ready to test',
        'test.observed': 'What did you observe?',
        'test.observedPlaceholder': 'One or two sentences: what happened, and where it differed from expected.',
        'test.needsObservation': 'Record what you saw before marking this failed.',
        'test.screenshot': 'Screenshot',
        'test.screenshotOf': 'Screenshot {index} of {total}',
        'test.remove': 'Remove',
        'test.dropHint': 'Paste into the note, drop, or choose a PNG/JPEG.',
        'test.pass': 'Pass',
        'test.fail': 'Fail',
        'test.cancel': 'Cancel this test',
                'test.addScreenshot': 'Add screenshot',
        'state.reading': 'Reading round…',
        'state.decisionSent': 'Decision sent to the agent.',
        'state.resultSent': 'Result sent to the agent.',
        'state.cancelled': 'Round cancelled.',
        'state.close': 'You can close this tab. The agent has the structured result.',
        'state.noRound': 'No round is open',
        'state.noRoundHint':
          'A round opens here automatically when the agent calls clarity_round or clarity_test. Keep this tab; it will show the next round in this conversation.',
        'state.roundCancelled': 'This round was cancelled.',
        'state.answered': 'This round is already answered.',
        'state.hasResult': 'The agent has the result. Open a new round for the next decision.',
        'state.returned': 'The tool call has returned.',
        'state.verdict': 'Verdict: {verdict}',
        'state.selected': ' · selected: {selected}',
        'bubble.label': 'Decision',
        'bubble.pass': 'Passed',
        'bubble.fail': 'Failed',
        'bubble.blocked': 'Blocked',
        'bubble.shots': 'Screenshots',
        'bubble.openShot': 'Open {name} in the sidebar',
        'bubble.accept': 'Accepted',
        'bubble.revise': 'Asked for changes',
        'bubble.reject': 'Turned it down',
        'bubble.variant': 'variant {label}',
        'bubble.note': 'Note',
        'bubble.noteLine': 'Note: {note}',
        'bubble.partial': 'Partial record: background result not collected.',
        'record.observed': 'Observed',
        'record.partial':
          'Partial record: the background result was not collected, so the selected variant and comments may be missing.',
        'strip.overview': 'Overview',
        'strip.waiting': 'Waiting',
        'strip.label': 'Rounds',
        'overview.title': 'This conversation',
        'overview.count': '{total} rounds',
        'overview.summary': '{decided} decided · {waiting} waiting',
        'overview.back': 'Back to this round',
        'overview.copy': 'Copy Markdown',
        'overview.download': 'Download HTML',
        'overview.copied': 'Copied',
        'overview.empty': 'Nothing has been decided in this conversation yet.',
        'overview.selected': 'chose {label}',
        'overview.comments': '{count} comments',
        'overview.cancelled': 'Cancelled',
        'overview.partial': 'partial',
        'overview.heading': 'Design process',
        'overview.meta': 'Conversation {id} · exported {at}',
        'bubble.copy': 'Copy',
        'bubble.copied': 'Copied',
        'tab.guide': 'Artifact rounds: a decision shown, annotated, and chosen while the agent waits.',
      },
      zh: {
        'header.realTest': '真机测试',
        'header.decision': '决定',
        'header.candidate': '版本：',
        'header.fromSubagent': '来自子代理',
        'advice.why': '理由',
        'advice.recommended': '推荐',
        'advice.cost': '代价',
        'fidelity.real': '真实',
        'fidelity.mocked': '模拟',
        'fidelity.omitted': '省略',
        'anchor.variant': '整条变体',
        'comment.empty': '先写一条批注。',
        'comment.chooseVariant': '先选一条变体。',
        'comment.needsText': '要求修改或者拒绝，总得留下一条批注或说明。',
        'annotate.on': '标注中',
        'annotate.off': '标注',
        'annotate.anchored': '已锚定：{anchor}。交互已解锁，再点「标注」可以选别处。',
        'annotate.hint': '点一个元素、划一段文字，或者点代码里的某一行。',
        'annotate.offHint': '可以批注整条变体，也可以打开「标注」。',
        'comments.title': '批注',
        'comments.commentingOn': '正在批注',
        'comments.clear': '取消',
        'comments.emptyAnchored': '在这里写下你要说的。',
        'comments.showSpot': '在 artifact 里指给我看',
        'comments.remove': '删掉这条批注',
        'comments.edit': '编辑',
        'comments.save': '保存',
        'comments.cancelEdit': '取消',
        'comments.onVariant': '批注哪条变体',
        'anchor.whole': '整条变体',
        'anchor.element': '元素 · {text}',
        'anchor.text': '“{quote}”',
        'anchor.line': '第 {line} 行',
        'anchor.lines': '第 {start}–{end} 行',
        'anchor.other': '锚点',
        'composer.placeholderAnchored': '这里要改什么？（Ctrl+Enter 添加）',
        'composer.placeholder': '要改什么？（Ctrl+Enter 添加）',
        'composer.add': '添加',
        'note.label': '给 agent 的话（可选）',
        'note.placeholder': '一句话，让 agent 带进实现里。',
        'action.accept': '接受',
        'action.revise': '继续修改',
        'action.rejectAll': '都不要',
        'action.cancel': '取消这一轮',
        'test.preconditions': '前期准备',
        'test.steps': '测试步骤',
        'test.expected': '预期结果',
        'test.failure': '失败迹象',
        'test.rollback': '回滚方法',
        'test.prepared': '已构建 ',
        'test.noPrepared': '没有记录构建。',
        'test.run': '命令：',
        'test.copied': '已复制',
        'test.copy': '复制',
        'test.ready': '准备完成，开始测试',
        'test.observed': '你看到了什么？',
        'test.observedPlaceholder': '一两句话：发生了什么，哪里和预期不一样。',
        'test.needsObservation': '标成失败之前，先记下你看到了什么。',
        'test.screenshot': '截图',
        'test.screenshotOf': '截图 {index} / {total}',
        'test.remove': '移除',
        'test.dropHint': '粘贴进说明里、拖进来，或者选一张 PNG/JPEG。',
        'test.pass': '通过',
        'test.fail': '失败',
        'test.cancel': '取消该测试',
                'test.addScreenshot': '添加截图',
        'state.reading': '正在读取 round…',
        'state.decisionSent': '决定已经发给 agent。',
        'state.resultSent': '结果已经发给 agent。',
        'state.cancelled': 'round 已取消。',
        'state.close': '可以关掉这个标签页了，agent 已经拿到结构化结果。',
        'state.noRound': '现在没有打开的 round',
        'state.noRoundHint':
          'agent 调用 clarity_round 或 clarity_test 时，round 会自动开在这里。别关这个标签页；这个会话的下一个 round 还会出现在这儿。',
        'state.roundCancelled': '这个 round 已经取消。',
        'state.answered': '这个 round 已经答过了。',
        'state.hasResult': 'agent 已经拿到结果，下一个决定请开新的一轮。',
        'state.returned': '工具调用已经返回。',
        'state.verdict': '结论：{verdict}',
        'state.selected': ' · 选中：{selected}',
        'bubble.label': '决定',
        'bubble.pass': '已通过',
        'bubble.fail': '未通过',
        'bubble.blocked': '受阻',
        'bubble.shots': '截图',
        'bubble.openShot': '在右侧栏打开 {name}',
        'bubble.accept': '已接受',
        'bubble.revise': '要求修改',
        'bubble.reject': '都不要',
        'bubble.variant': '变体 {label}',
        'bubble.note': '说明',
        'bubble.noteLine': '说明：{note}',
        'bubble.partial': '记录不完整：后台结果未被收集。',
        'record.observed': '观察',
        'record.partial': '记录不完整：后台结果未被收集，选中的变体与批注可能缺失。',
        'strip.overview': '总览',
        'strip.waiting': '等待中',
        'strip.label': '轮次',
        'overview.title': '这个会话',
        'overview.count': '{total} 轮',
        'overview.summary': '{decided} 已决定 · {waiting} 在等',
        'overview.back': '回到这一轮',
        'overview.copy': '复制 Markdown',
        'overview.download': '下载 HTML',
        'overview.copied': '已复制',
        'overview.empty': '这个会话还没有决定过任何一轮。',
        'overview.selected': '选中 {label}',
        'overview.comments': '{count} 批注',
        'overview.cancelled': '已取消',
        'overview.partial': '不完整',
        'overview.heading': '设计流程',
        'overview.meta': '会话 {id} · 导出于 {at}',
        'bubble.copy': '复制',
        'bubble.copied': '已复制',
        'tab.guide': 'Artifact round：把一个决定摆出来，你标注、你选，agent 在旁边等。',
      },
    }

    function fillMessage(text, vars) {
      if (!vars) return text
      return text.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match))
    }

    // `apply` rebinds this through the locale service; until then the English table
    // is the answer, which is also what a composition without the service gets.
    let t = (key, vars) => fillMessage(MESSAGES.en[key] === undefined ? key : MESSAGES.en[key], vars)

    const root = {
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
      // No bottom padding: the decision bar is the last child and carries its own,
      // so a pinned bar sits flush with the bottom of the pane instead of floating.
      padding: '10px 12px 0',
      fontFamily: FONT,
      fontSize: '12px',
      lineHeight: '18px',
      color: 'var(--dsw-alias-label-primary)',
    }
    /** A root for a state with no decision bar under it. */
    const rootPadded = { ...root, padding: '10px 12px 18px' }
    /**
     * The scroll root's props: the motion scope the stylesheet hangs off, so every
     * control inside the panel shares one set of timings.
     * @param {object} [style] - root, or rootPadded for a state with no decision bar.
     * @returns {object} props for the panel's scroll root.
     */
    function scope(style) {
      return { className: 'clarity-scope', style: style || root }
    }
    const eyebrow = {
      color: MUTED,
      fontSize: '10px',
      lineHeight: '15px',
      fontWeight: 650,
      letterSpacing: '0.08em',
      textTransform: 'uppercase',
    }
    const title = { margin: '2px 0 0', fontSize: '16px', lineHeight: '22px', fontWeight: 650 }
    const context = { margin: 0, color: 'var(--dsw-alias-label-secondary)' }
    const meta = { display: 'flex', flexWrap: 'wrap', gap: '4px 12px', color: 'var(--dsw-alias-label-secondary)' }
    const section = { display: 'flex', flexDirection: 'column', gap: '6px' }
    const sectionTitle = {
      color: MUTED,
      fontSize: '10px',
      lineHeight: '15px',
      fontWeight: 650,
      letterSpacing: '0.06em',
    }
    const card = {
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      padding: '8px',
      background: 'var(--dsw-alias-bg-layer-1)',
      border: HAIRLINE,
      borderRadius: 'var(--dsw-radius-md)',
    }
    const variantCard = {
      ...card,
      minWidth: 0,
      cursor: 'pointer',
      overflow: 'hidden',
      padding: 0,
      // No inline `outline`: the stylesheet owns the focus ring, and an inline
      // declaration would beat it — and the browser's own ring would be gone too.
    }
    const variantGrid = {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
      gap: '8px',
    }
    const vhead = {
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      padding: '7px 8px',
      borderBottom: HAIRLINE,
      minWidth: 0,
    }
    const radio = { color: BRAND, fontSize: '13px', lineHeight: '13px', flex: 'none' }
    const vlabel = { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
    const frame = {
      width: '100%',
      height: '300px',
      border: 0,
      display: 'block',
      background: '#fff',
    }
    const FIDELITY_TONE = {
      real: 'var(--dsw-alias-state-success-primary, #2da44e)',
      mocked: '#d4a72c',
      omitted: MUTED,
    }
    const fidelity = {
      padding: '6px 8px',
      color: MUTED,
      fontSize: '10px',
      lineHeight: '15px',
      display: 'flex',
      flexDirection: 'column',
      gap: '2px',
    }
    // The dot sits on the same visual centre as the 15px line it labels. With
    // `baseline` alignment it lands a pixel low: the glyph box and the dot box
    // have different heights, so only an explicit offset lines them up.
    const fidelityRow = { display: 'flex', alignItems: 'flex-start', gap: '5px' }
    const fidelityDot = { flex: 'none', width: '5px', height: '5px', marginTop: '5px', borderRadius: '50%' }
    const fidelityLabel = { flex: 'none', width: '2.6em', whiteSpace: 'nowrap' }
    // What this variant argues for and what it costs, inside the card it belongs
    // to: the alternative was a round-level list the eye had to pair with a badge.
    const advice = {
      padding: '6px 8px',
      display: 'flex',
      flexDirection: 'column',
      gap: '2px',
      fontSize: '10px',
      lineHeight: '15px',
      borderTop: HAIRLINE,
    }
    const adviceRow = { display: 'flex', alignItems: 'flex-start', gap: '5px' }
    const adviceLabel = { flex: 'none', width: '2.6em', fontWeight: 650, letterSpacing: '.06em', color: MUTED, whiteSpace: 'nowrap' }
    const adviceValue = { flex: '1 1 0', minWidth: 0, color: 'var(--dsw-alias-label-secondary)' }
    // A light marker on the one card the round recommends; the other card carries
    // its own why without it, so the mark keeps meaning rather than decorating both.
    const recommendedTag = {
      display: 'inline-block',
      alignSelf: 'flex-start',
      padding: '0 6px',
      border: HAIRLINE,
      borderRadius: '99px',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: BRAND,
      fontSize: '10px',
      lineHeight: '15px',
      fontWeight: 650,
    }
    const sourceLine = {
      padding: '0 8px 5px',
      color: MUTED,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: '10px',
      lineHeight: '14px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }
    const buttonBase = {
      font: 'inherit',
      fontSize: '12px',
      lineHeight: '18px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '5px 10px',
      borderRadius: 'var(--dsw-radius-md)',
      border: HAIRLINE,
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-primary)',
      cursor: 'pointer',
    }
    const buttonPrimary = {
      ...buttonBase,
      background: 'var(--dsw-alias-label-primary)',
      borderColor: 'var(--dsw-alias-label-primary)',
      color: 'var(--dsw-alias-bg-base)',
      fontWeight: 600,
    }
    // The verdict bar is one choice, not a primary answer with satellites: every verb
    // in it answers the same question, so they share one frame and differ only in ink.
    // Nothing is filled — a filled verb tells the eye which answer is correct, and in
    // a test gate that reads as "passing is expected".
    const seg = {
      display: 'flex',
      flex: '1 1 220px',
      minWidth: 0,
      border: HAIRLINE,
      borderRadius: 'var(--dsw-radius-md)',
      overflow: 'hidden',
      background: 'var(--dsw-alias-bg-layer-2)',
    }
    const segCell = {
      font: 'inherit',
      fontSize: '12px',
      lineHeight: '18px',
      flex: '1 1 auto',
      minWidth: 0,
      height: '30px',
      padding: '0 6px',
      border: 0,
      borderLeft: HAIRLINE,
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      cursor: 'pointer',
    }
    const segFirst = { ...segCell, borderLeft: 0 }
    const segHeavy = { color: 'var(--dsw-alias-label-primary)', fontWeight: 600 }
    const segLight = { color: ERROR }
    // Leaving is not an answer: it sits outside the frame, with the weight of a link.
    const buttonQuiet = {
      ...buttonBase,
      flex: 'none',
      height: '30px',
      padding: '0 8px',
      border: 0,
      background: 'transparent',
      color: MUTED,
    }
    const buttonDisabled = { opacity: 0.45, cursor: 'default' }
    const input = {
      font: 'inherit',
      width: '100%',
      boxSizing: 'border-box',
      padding: '5px 7px',
      border: HAIRLINE,
      borderRadius: 'var(--dsw-radius-sm)',
      background: 'var(--dsw-alias-bg-base)',
      color: 'var(--dsw-alias-label-primary)',
      outline: 'none',
    }
    // The bar pins to the bottom of the pane. A decision is the point of this tab,
    // and reaching it must not depend on how much advice a variant carries.
    const actions = {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '6px',
      alignItems: 'center',
      position: 'sticky',
      bottom: 0,
      zIndex: 2,
      // `auto` pushes a short round's bar to the foot of the pane instead of letting
      // it float right under the note; when the content overflows it resolves to 0.
      marginTop: 'auto',
      padding: '8px 0 10px',
      borderTop: HAIRLINE,
      background: 'var(--dsw-alias-bg-base)',
    }
    // The variant a comment belongs to is a choice of two, not a dropdown: at the
    // sidebar's width that is one tap, and it never hides the option you are on.
    const chip = {
      font: 'inherit',
      fontSize: '11px',
      lineHeight: '16px',
      padding: '1px 8px',
      borderRadius: '99px',
      border: HAIRLINE,
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-secondary)',
      cursor: 'pointer',
    }
    const chipOn = { ...chip, borderColor: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-label-primary)', fontWeight: 600 }
    const chipRow = { display: 'flex', flex: 'none', alignItems: 'center', gap: '4px', paddingBottom: '5px' }
    const countChip = {
      display: 'inline-block',
      minWidth: '15px',
      marginLeft: '2px',
      padding: '0 5px',
      border: HAIRLINE,
      borderRadius: '99px',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: MUTED,
      fontSize: '10px',
      lineHeight: '14px',
      fontWeight: 650,
      textAlign: 'center',
    }
    const commentItem = {
      display: 'flex',
      gap: '6px',
      alignItems: 'flex-start',
      padding: '5px 7px',
      border: HAIRLINE,
      borderRadius: 'var(--dsw-radius-sm)',
      background: 'var(--dsw-alias-bg-layer-1)',
    }
    const commentVariant = { flex: 'none', color: BRAND, fontWeight: 600, fontSize: '10px', lineHeight: '16px' }
    const annotationBar = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flexWrap: 'wrap',
      padding: '6px 8px',
      background: 'var(--dsw-alias-bg-layer-1)',
      border: HAIRLINE,
      borderRadius: 'var(--dsw-radius-md)',
    }
    const anchorTag = {
      display: 'inline-flex',
      alignItems: 'center',
      minWidth: 0,
      maxWidth: '100%',
      padding: '0 6px',
      border: '0.5px solid var(--dsw-alias-border-l2)',
      borderRadius: '99px',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '10px',
      lineHeight: '17px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }
    const linkButton = {
      font: 'inherit',
      fontSize: '10px',
      lineHeight: '16px',
      padding: 0,
      border: 0,
      background: 'transparent',
      color: MUTED,
      cursor: 'pointer',
      textDecoration: 'underline',
      textUnderlineOffset: '2px',
    }
    const errorText = { color: ERROR }
    const successText = { color: 'var(--dsw-alias-state-success-primary)' }
    const list = { margin: 0, paddingLeft: '18px', color: 'var(--dsw-alias-label-secondary)' }
    const preparedLine = { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', margin: '0 0 8px' }
    // Words a record reads back: the user's own, kept as they were written.
    const readText = { color: 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }

    function ClarityIcon(props) {
      const size = props && props.size ? props.size : 14
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          fill: 'none',
          'aria-hidden': true,
          style: { display: 'block', flex: 'none' },
        },
        h('path', {
          d: 'M5.8 18.6V7.6a3.4 3.4 0 0 1 3.4-3.4h5.6a3.4 3.4 0 0 1 3.4 3.4v4a3.4 3.4 0 0 1-3.4 3.4H8.8z',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M9.2 6.6h5.6l.7 2.2L12 12.8 8.5 8.8l.7-2.2Z',
          fill: 'currentColor',
        }),
      )
    }

    async function api(path, init) {
      const response = await fetch(API + path, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init && init.headers ? init.headers : {}) },
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || (body && body.error)) {
        const message = body && body.error && body.error.message ? body.error.message : `request failed (${response.status})`
        throw new Error(message)
      }
      return body
    }

    function variantLabel(round, id) {
      if (!id) return 'Round'
      const found = round.variants.find((variant) => variant.id === id)
      return found ? found.label : id
    }

    /** HH:MM for an ISO timestamp or epoch millis; the raw value when it does not parse. */
    function clock(value) {
      const at = new Date(value)
      if (Number.isNaN(at.getTime())) return String(value)
      return String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0')
    }

    /**
     * The date too, for a record read back days later: HH:MM alone would not say
     * which day the decision was made on.
     */
    function stamp(value) {
      const at = new Date(value)
      if (Number.isNaN(at.getTime())) return String(value)
      const pad = (number) => String(number).padStart(2, '0')
      return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${clock(at)}`
    }

    /** The last path segment, for a label the call did not give. */
    function baseName(path) {
      const parts = String(path || '').split('/')
      const last = parts[parts.length - 1]
      return last === '' ? String(path || '') : last
    }

    function contentHash(html) {
      let hash = 2166136261
      for (let i = 0; i < html.length; i += 1) {
        hash ^= html.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
      }
      return (hash >>> 0).toString(16).padStart(8, '0')
    }

    function shortText(value, limit) {
      const text = String(value || '').trim()
      return text.length > limit ? text.slice(0, limit - 1) + '…' : text
    }

    function anchorLabel(anchor) {
      if (!anchor || anchor.kind === 'variant') return t('anchor.whole')
      if (anchor.kind === 'element') {
        return t('anchor.element', { text: shortText(anchor.text || anchor.selector, 42) })
      }
      if (anchor.kind === 'text') return t('anchor.text', { quote: shortText(anchor.quote, 40) })
      if (anchor.kind === 'line') {
        return anchor.start === anchor.end
          ? t('anchor.line', { line: anchor.start })
          : t('anchor.lines', { start: anchor.start, end: anchor.end })
      }
      return t('anchor.other')
    }

    function isAnchor(anchor) {
      if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) return false
      if (anchor.kind === 'variant') return true
      if (anchor.kind === 'element') {
        return typeof anchor.selector === 'string' && anchor.selector !== '' && anchor.selector.length <= 500
      }
      if (anchor.kind === 'text') {
        return typeof anchor.quote === 'string' && anchor.quote !== '' && anchor.quote.length <= 500
      }
      if (anchor.kind === 'line') {
        return (
          typeof anchor.path === 'string' &&
          anchor.path !== '' &&
          Number.isInteger(anchor.start) &&
          Number.isInteger(anchor.end) &&
          anchor.start >= 1 &&
          anchor.end >= anchor.start
        )
      }
      return false
    }

    function safeJson(value) {
      return JSON.stringify(value).replace(/</g, '\\u003c')
    }

    function withBridge(html, variantId) {
      const config = '<script>window.__CLARITY_VARIANT__=' + safeJson(variantId) + ';</script>'
      const bridge = '<script>(' + clarityBridge.toString() + ')();</script>'
      const injection = config + bridge
      const close = html.toLowerCase().lastIndexOf('</body>')
      if (close === -1) return html + injection
      return html.slice(0, close) + injection + html.slice(close)
    }

    /**
     * Runs inside the sandboxed artifact iframe. It must stay self-contained: the
     * client half has no build step, so this function is serialised with toString().
     */
    // clarity-bridge:start
    function clarityBridge() {
      var variantId = window.__CLARITY_VARIANT__ || ''
      var enabled = false
      var hovered = null
      var locked = null
      var suppressClick = false
      var lastLine = null
      var highlightTimer = null
      var pressed = false
      var dragged = false
      var pressX = 0
      var pressY = 0

      function send(payload) {
        payload.__clarity = true
        payload.variantId = variantId
        try {
          parent.postMessage(payload, '*')
        } catch (error) {
          // The tab was torn down mid-message.
        }
      }

      function cssEscape(value) {
        if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(String(value))
        return String(value).replace(/["\\]/g, '\\$&')
      }

      function selectorFor(element) {
        if (!element || element.nodeType !== 1) return ''
        var anchored = element.closest('[data-anchor], [data-clarity-anchor]')
        if (anchored) {
          var name = anchored.hasAttribute('data-anchor') ? 'data-anchor' : 'data-clarity-anchor'
          return '[' + name + '="' + cssEscape(anchored.getAttribute(name)) + '"]'
        }
        if (element.id && document.querySelectorAll('#' + cssEscape(element.id)).length === 1) {
          return '#' + cssEscape(element.id)
        }
        var parts = []
        var node = element
        while (node && node.nodeType === 1 && node !== document.body) {
          var tag = node.tagName.toLowerCase()
          var parentElement = node.parentElement
          if (!parentElement) break
          var index = 1
          var sibling = node
          while ((sibling = sibling.previousElementSibling)) {
            if (sibling.tagName === node.tagName) index += 1
          }
          parts.unshift(tag + ':nth-of-type(' + index + ')')
          node = parentElement
        }
        return parts.length === 0 ? 'body' : 'body > ' + parts.join(' > ')
      }

      function elementAnchor(target) {
        if (!target || target.nodeType !== 1) return null
        var element =
          target.closest(
            '[data-anchor], [data-clarity-anchor], button, a, input, select, textarea, h1, h2, h3, h4, p, li, td, th, label, [role="button"]',
          ) || target
        if (element === document.body || element === document.documentElement) return null
        var selector = selectorFor(element)
        if (!selector) return null
        var text = String(element.innerText || element.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 120)
        return { anchor: { kind: 'element', selector: selector, text: text }, element: element }
      }

      function textAnchor() {
        var selection = window.getSelection ? window.getSelection() : null
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
        var quote = String(selection.toString() || '')
          .replace(/\s+/g, ' ')
          .trim()
        if (quote === '') return null
        var range = selection.getRangeAt(0)
        var container = range.commonAncestorContainer
        var element = container.nodeType === 1 ? container : container.parentElement
        if (!element) return null
        var full = String(element.textContent || '').replace(/\s+/g, ' ')
        var at = full.indexOf(quote)
        return {
          anchor: {
            kind: 'text',
            quote: quote.slice(0, 300),
            prefix: at > 0 ? full.slice(Math.max(0, at - 40), at) : '',
            suffix: at >= 0 ? full.slice(at + quote.length, at + quote.length + 40) : '',
          },
          element: element,
        }
      }

      function lineAnchor(event, target) {
        var pre = target && target.closest ? target.closest('pre') : null
        if (!pre) return null
        var rect = pre.getBoundingClientRect()
        var style = window.getComputedStyle(pre)
        var lineHeight = parseFloat(style.lineHeight)
        if (!isFinite(lineHeight) || lineHeight <= 0) lineHeight = (parseFloat(style.fontSize) || 14) * 1.5
        var padTop = parseFloat(style.paddingTop) || 0
        var offset = event.clientY - rect.top - padTop
        var line = Math.max(1, Math.floor(offset / lineHeight) + 1)
        var total = String(pre.textContent || '').split('\n').length
        line = Math.min(line, Math.max(1, total))
        var base = parseInt(pre.getAttribute('data-line-start') || '1', 10)
        if (!isFinite(base) || base < 1) base = 1
        var start = base + line - 1
        var end = start
        var path = pre.getAttribute('data-path') || selectorFor(pre) || 'code'
        if (event.shiftKey && lastLine && lastLine.path === path) {
          start = Math.min(lastLine.start, start)
          end = Math.max(lastLine.end, end)
        }
        lastLine = { path: path, start: start, end: end }
        return { anchor: { kind: 'line', path: path, start: start, end: end }, element: pre }
      }

      function clearLock() {
        if (!locked) return
        if (locked.__clarityLockOutline !== undefined) {
          locked.style.outline = locked.__clarityLockOutline
          locked.style.outlineOffset = locked.__clarityLockOffset
          delete locked.__clarityLockOutline
          delete locked.__clarityLockOffset
        }
        locked = null
      }

      function lockTarget(element) {
        if (!element || element.nodeType !== 1) return
        if (hovered === element) hovered = null
        if (locked && locked !== element) clearLock()
        if (!locked) {
          element.__clarityLockOutline = element.style.outline
          element.__clarityLockOffset = element.style.outlineOffset
          locked = element
        }
        element.style.outline = '2px solid #f59e0b'
        element.style.outlineOffset = '2px'
      }

      function clearHover() {
        if (!hovered) return
        if (hovered.__clarityOutline !== undefined) {
          hovered.style.outline = hovered.__clarityOutline
          hovered.style.outlineOffset = hovered.__clarityOffset
          delete hovered.__clarityOutline
          delete hovered.__clarityOffset
        }
        hovered = null
      }

      function hover(event) {
        if (!enabled) return
        if (pressed && (Math.abs(event.clientX - pressX) > 3 || Math.abs(event.clientY - pressY) > 3)) {
          dragged = true
        }
        var target = event.target
        if (!target || target.nodeType !== 1 || target === hovered) return
        clearHover()
        if (target === document.body || target === document.documentElement) return
        target.__clarityOutline = target.style.outline
        target.__clarityOffset = target.style.outlineOffset
        target.style.outline = '2px solid #f59e0b'
        target.style.outlineOffset = '1px'
        hovered = target
      }

      function flash(element) {
        if (!element) return
        var previous = element.style.boxShadow
        element.style.boxShadow = '0 0 0 3px rgba(37, 99, 235, .55)'
        try {
          element.scrollIntoView({ block: 'center', behavior: 'smooth' })
        } catch (error) {
          element.scrollIntoView()
        }
        clearTimeout(highlightTimer)
        highlightTimer = setTimeout(function () {
          element.style.boxShadow = previous
        }, 1800)
      }

      function focusAnchor(anchor) {
        if (!anchor || !anchor.kind) return
        if (anchor.kind === 'element') {
          try {
            flash(document.querySelector(anchor.selector))
          } catch (error) {
            // The selector may no longer resolve after an edit.
          }
          return
        }
        if (anchor.kind === 'line') {
          try {
            flash(document.querySelector(anchor.path))
          } catch (error) {
            // A file path is not necessarily a selector.
          }
          return
        }
        if (anchor.kind === 'text') {
          var nodes = document.querySelectorAll('body *')
          for (var i = 0; i < nodes.length; i += 1) {
            if (String(nodes[i].textContent || '').replace(/\s+/g, ' ').indexOf(anchor.quote) !== -1) {
              flash(nodes[i])
              return
            }
          }
        }
      }

      function onClick(event) {
        if (!enabled) return
        if (suppressClick) {
          suppressClick = false
          return
        }
        var picked = lineAnchor(event, event.target) || elementAnchor(event.target)
        if (!picked) return
        event.preventDefault()
        event.stopPropagation()
        clearHover()
        lockTarget(picked.element)
        send({ type: 'anchor', anchor: picked.anchor })
      }

      function onMouseDown(event) {
        if (!enabled) return
        pressed = true
        dragged = false
        suppressClick = false
        pressX = event.clientX
        pressY = event.clientY
      }

      function onMouseUp() {
        if (!enabled) return
        var wasDragged = dragged
        pressed = false
        dragged = false
        if (!wasDragged) return
        var picked = textAnchor()
        if (!picked) return
        suppressClick = true
        lockTarget(picked.element)
        send({ type: 'anchor', anchor: picked.anchor })
      }

      function onMessage(event) {
        var data = event.data
        if (!data || data.__clarity !== true) return
        if (data.type === 'mode') {
          enabled = data.enabled === true
          document.documentElement.style.cursor = enabled ? 'crosshair' : ''
          if (!enabled) clearHover()
          return
        }
        if (data.type === 'focus') focusAnchor(data.anchor)
      }

      document.addEventListener('click', onClick, true)
      document.addEventListener('mousedown', onMouseDown, true)
      document.addEventListener('mouseup', onMouseUp, true)
      document.addEventListener('mousemove', hover, true)
      window.addEventListener('message', onMessage)
    }
    // clarity-bridge:end

    function Header(props) {
      const round = props.round
      const isTest = round.kind === 'test'
      // A subagent's session has no row of its own; saying where a round came
      // from is the one thing the tab cannot otherwise show. A live round carries
      // it in `session`; a record read back from the history route carries it as
      // the boolean it was folded into.
      const fromSubagent =
        round.fromSubagent === true ||
        (round.session !== null && typeof round.session === 'object' && round.session.origin === 'subagent')
      // A test round's decision string is composed for the model ("Real test: …").
      // It is not what a person should read at the top of the tab, so the title is
      // the kind and the candidate moves into the meta line.
      return h(
        'div',
        { style: section },
        isTest ? null : h('div', { style: eyebrow }, t('header.decision')),
        h('h2', { style: title }, isTest ? t('header.realTest') : round.decision),
        fromSubagent ? h('div', { style: { ...meta, color: MUTED, fontSize: '10px' } }, t('header.fromSubagent')) : null,
        round.context ? h('p', { style: context }, round.context) : null,
        isTest
          ? h('div', { style: meta }, h('span', null, h('b', null, t('header.candidate')), round.candidate))
          : null,
      )
    }

    /**
     * A variant's argument, falling back to the retired `recommendation` string.
     *
     * A round stored before the schema split carried one sentence on the one variant
     * it argued for. The log is read, never rewritten, so an old record still shows
     * that sentence where every new variant carries its own `why`.
     */
    function whyOf(variant) {
      if (typeof variant.why === 'string' && variant.why !== '') return variant.why
      return typeof variant.recommendation === 'string' ? variant.recommendation : ''
    }

    /** Whether a variant is the round's recommendation, including a round stored before the flag. */
    function isRecommended(variant) {
      if (variant.recommended === true) return true
      // A boolean is the new shape and it wins; only a round without one falls back
      // to the old sentence, which was itself the "recommended" signal.
      if (typeof variant.recommended === 'boolean') return false
      return typeof variant.recommendation === 'string' && variant.recommendation !== ''
    }

    function Advice(props) {
      const variant = props.variant
      const rows = []
      const recommended = isRecommended(variant)
      if (recommended) {
        rows.push(
          h('div', { key: 'recommended', style: adviceRow }, h('span', { style: recommendedTag }, t('advice.recommended'))),
        )
      }
      const why = whyOf(variant)
      if (why !== '') {
        rows.push(
          h(
            'div',
            { key: 'why', style: adviceRow },
            h('span', { style: recommended ? { ...adviceLabel, color: BRAND } : adviceLabel }, t('advice.why')),
            h('span', { style: adviceValue }, why),
          ),
        )
      }
      const cost = Array.isArray(variant.cost) ? variant.cost : []
      cost.forEach((item, index) => {
        rows.push(
          h(
            'div',
            { key: `cost-${index}`, style: adviceRow },
            h('span', { style: adviceLabel }, index === 0 ? t('advice.cost') : ''),
            h('span', { style: adviceValue }, item),
          ),
        )
      })
      if (rows.length === 0) return null
      // Inside the card and above the fidelity rows: the argument and its price
      // belong to the variant they describe, not to a list below both cards.
      return h('div', { style: advice }, rows)
    }

    function Fidelity(props) {
      const variant = props.variant
      const rows = []
      if (variant.real && variant.real.length) rows.push({ key: 'fidelity.real', tone: FIDELITY_TONE.real, value: variant.real.join(', ') })
      if (variant.mocked && variant.mocked.length) rows.push({ key: 'fidelity.mocked', tone: FIDELITY_TONE.mocked, value: variant.mocked.join(', ') })
      if (variant.omitted && variant.omitted.length) rows.push({ key: 'fidelity.omitted', tone: FIDELITY_TONE.omitted, value: variant.omitted.join(', ') })
      if (rows.length === 0) return null
      // Three rows with a dot and an aligned label: as one joined line the three
      // words read as a single grey sentence and stop being distinguishable.
      return h(
        'div',
        { style: fidelity },
        rows.map((row) =>
          h(
            'div',
            { key: row.key, style: fidelityRow },
            h('span', { style: { ...fidelityDot, background: row.tone } }),
            h('span', { style: fidelityLabel }, t(row.key)),
            h('span', { style: { flex: '1 1 0', minWidth: 0 } }, row.value),
          ),
        ),
      )
    }

    // The panel is unmounted whenever another right-sidebar tab is shown, and a
    // reload empties every hook, so a draft kept only in component state is gone
    // on the way back. One draft per round lives here, and in this tab's
    // sessionStorage: a reload keeps it, closing the tab is the end of it.
    const drafts = new Map()
    const DRAFT_LIMIT = 20
    const DRAFT_PREFIX = 'clarity.draft.'
    const DRAFT_FIELDS = [
      'selected',
      'comments',
      'commentText',
      'commentVariantId',
      'editingIndex',
      'editText',
      'pendingAnchor',
      'annotate',
      'note',
    ]

    // A host that blocks storage must cost a reload, not the panel.
    function draftStorage() {
      try {
        const store = window.sessionStorage
        return store && typeof store.getItem === 'function' ? store : null
      } catch {
        return null
      }
    }

    function draftPayload(draft) {
      const payload = {}
      for (const name of DRAFT_FIELDS) payload[name] = draft[name]
      return payload
    }

    // Storage is not ours alone: anything that is not the shape we wrote is
    // dropped rather than half-believed.
    function readStoredDraft(roundId) {
      const store = draftStorage()
      if (store === null) return null
      try {
        const raw = store.getItem(DRAFT_PREFIX + roundId)
        if (typeof raw !== 'string' || raw === '') return null
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
        if (!Array.isArray(parsed.comments)) return null
        return parsed
      } catch {
        return null
      }
    }

    function saveDraft(draft) {
      const store = draftStorage()
      if (store === null) return
      try {
        store.setItem(DRAFT_PREFIX + draft.roundId, JSON.stringify(draftPayload(draft)))
      } catch {
        // A full or frozen storage is not worth a broken panel.
      }
    }

    function forgetDraft(roundId) {
      drafts.delete(roundId)
      const store = draftStorage()
      if (store === null) return
      try {
        store.removeItem(DRAFT_PREFIX + roundId)
      } catch {
        // Nothing to do: the entry will go with the tab.
      }
    }

    // One tab can meet many rounds; the oldest stored draft goes first.
    function sweepStoredDrafts() {
      const store = draftStorage()
      if (store === null || typeof store.key !== 'function') return
      try {
        const keys = []
        for (let index = 0; index < store.length; index += 1) {
          const key = store.key(index)
          if (typeof key === 'string' && key.startsWith(DRAFT_PREFIX)) keys.push(key)
        }
        while (keys.length > DRAFT_LIMIT) {
          const key = keys.shift()
          if (typeof key === 'string') store.removeItem(key)
        }
      } catch {
        // A storage we cannot enumerate is one we simply do not prune.
      }
    }

    function draftOf(roundId, seed) {
      const cached = drafts.get(roundId)
      if (cached !== undefined) return cached
      const draft = {
        roundId,
        selected: seed,
        comments: [],
        commentText: '',
        commentVariantId: seed,
        editingIndex: null,
        editText: '',
        pendingAnchor: null,
        annotate: true,
        note: '',
      }
      const stored = readStoredDraft(roundId)
      if (stored !== null) {
        for (const name of DRAFT_FIELDS) {
          if (stored[name] !== undefined) draft[name] = stored[name]
        }
      }
      drafts.set(roundId, draft)
      while (drafts.size > DRAFT_LIMIT) {
        forgetDraft(drafts.keys().next().value)
      }
      sweepStoredDrafts()
      return draft
    }

    // A field that outlives the panel. The draft is the source of truth; the
    // hook state only mirrors it, so a write still redraws, and both the tab
    // and a reload read the same draft back.
    function useRemembered(draft, name) {
      const [value, setValue] = React.useState(draft[name])
      const write = (next) => {
        const resolved = typeof next === 'function' ? next(draft[name]) : next
        draft[name] = resolved
        setValue(resolved)
        saveDraft(draft)
      }
      return [value, write]
    }

    function DecisionView(props) {
      const round = props.round
      // The recommended variant is the one that sets `recommended: true`. A round
      // stored before that flag existed still carries the old `recommendation`
      // sentence on the variant it recommended; fall back to it, then to the first.
      const recommended =
        round.variants.find((variant) => variant.recommended === true) ??
        round.variants.find((variant) => variant.recommendation)
      const recommendedId = (recommended ?? round.variants[0] ?? {}).id ?? null
      const draft = draftOf(round.id, recommendedId)
      const [selected, setSelected] = useRemembered(draft, 'selected')
      const [comments, setComments] = useRemembered(draft, 'comments')
      const [commentText, setCommentText] = useRemembered(draft, 'commentText')
      const [commentVariantId, setCommentVariantId] = useRemembered(draft, 'commentVariantId')
      // One comment at a time turns back into an input: its anchor and the
      // variant it belongs to stay on screen while its text is rewritten.
      const [editingIndex, setEditingIndex] = useRemembered(draft, 'editingIndex')
      const [editText, setEditText] = useRemembered(draft, 'editText')
      const [pendingAnchor, setPendingAnchor] = useRemembered(draft, 'pendingAnchor')
      const [annotate, setAnnotate] = useRemembered(draft, 'annotate')
      const [note, setNote] = useRemembered(draft, 'note')
      const [error, setError] = React.useState(null)
      // The comment this session just added, so only that one rises into place.
      const [lastAdded, setLastAdded] = React.useState(-1)
      // Which verb is in flight, if any. One boolean was not enough: every verb shares
      // the same bar, and the accept button was reporting sends it had not been asked
      // to make.
      const [pending, setPending] = React.useState(null)
      // Sent from this view. The panel turns the round into its record; until that
      // swap lands the verbs stay quiet, so a second click cannot send twice.
      const [done, setDone] = React.useState(false)
      const busy = pending !== null
      const frameRefs = React.useRef(new Map())
      const composerRef = React.useRef(null)

      const disabled = busy || done

      React.useEffect(() => {
        function onMessage(event) {
          const data = event.data
          if (!data || data.__clarity !== true || data.type !== 'anchor') return
          const variant = round.variants.find((entry) => entry.id === data.variantId)
          if (!variant) return
          const iframe = frameRefs.current.get(variant.id)
          if (!iframe || event.source !== iframe.contentWindow) return
          if (!isAnchor(data.anchor)) return
          setPendingAnchor({ variantId: variant.id, anchor: data.anchor })
          setSelected(variant.id)
          setAnnotate(false)
          setError(null)
          if (composerRef.current) {
            composerRef.current.focus()
            try {
              composerRef.current.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
            } catch {
              // Older engines scroll on focus alone.
            }
          }
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [round])

      React.useEffect(() => {
        for (const iframe of frameRefs.current.values()) {
          postMode(iframe)
        }
      }, [annotate])

      function postMode(iframe) {
        try {
          iframe.contentWindow.postMessage({ __clarity: true, type: 'mode', enabled: annotate }, '*')
        } catch {
          // The iframe is between loads.
        }
      }

      function addComment() {
        const text = commentText.trim()
        if (text === '') {
          setError(t('comment.empty'))
          return
        }
        const variantId = pendingAnchor ? pendingAnchor.variantId : commentVariantId
        const variant = round.variants.find((entry) => entry.id === variantId)
        if (!variant) {
          setError(t('comment.chooseVariant'))
          return
        }
        setComments((current) => [
          ...current,
          {
            variantId,
            text,
            anchor: pendingAnchor ? pendingAnchor.anchor : { kind: 'variant' },
            artifactHash: contentHash(variant.html),
          },
        ])
        setLastAdded(comments.length)
        setPendingAnchor(null)
        setCommentText('')
        setError(null)
      }

      function focusComment(comment) {
        const iframe = frameRefs.current.get(comment.variantId)
        if (!iframe) return
        try {
          iframe.contentWindow.postMessage(
            { __clarity: true, type: 'focus', anchor: comment.anchor || { kind: 'variant' } },
            '*',
          )
        } catch {
          // The artifact is between loads.
        }
      }

      function removeComment(index) {
        setComments((current) => current.filter((_, i) => i !== index))
        setLastAdded(-1)
        // An edit that was open follows the list: it closes with the comment it
        // belonged to, and shifts up when an earlier comment goes.
        if (editingIndex === index) {
          setEditingIndex(null)
          setEditText('')
        } else if (editingIndex !== null && index < editingIndex) {
          setEditingIndex(editingIndex - 1)
        }
      }

      // Rewriting a comment keeps its anchor, its variant, and its place in the
      // list: only the text is replaced. An empty save is refused rather than
      // silently deleting the comment.
      function saveEdit() {
        const text = editText.trim()
        if (text === '') {
          setError(t('comment.empty'))
          return false
        }
        setComments((current) => current.map((entry, i) => (i === editingIndex ? { ...entry, text } : entry)))
        setEditingIndex(null)
        setEditText('')
        setError(null)
        return true
      }

      function beginEdit(index) {
        if (editingIndex === index) return
        // Opening another comment saves the one being edited; refusing the save
        // keeps the current one open instead of losing what was typed.
        if (editingIndex !== null && !saveEdit()) return
        setEditingIndex(index)
        setEditText(comments[index].text)
        setError(null)
      }

      function cancelEdit() {
        setEditingIndex(null)
        setEditText('')
        setError(null)
      }

      async function submit(verdict) {
        // A comment typed into the box but never added travels with the decision.
        // Losing what you just wrote is worse than sending one comment too many.
        const unsent = commentText.trim()
        const variantId = pendingAnchor ? pendingAnchor.variantId : commentVariantId
        const variant = round.variants.find((entry) => entry.id === variantId)
        const carried =
          unsent === '' || !variant
            ? null
            : {
                variantId,
                text: unsent,
                anchor: pendingAnchor ? pendingAnchor.anchor : { kind: 'variant' },
                artifactHash: contentHash(variant.html),
              }
        // An edit typed but not saved travels with the decision too: it is the
        // same loss as an unsent comment, and this decision is what it was for.
        const rewritten = editingIndex !== null && editText.trim() !== ''
        const base = rewritten
          ? comments.map((entry, i) => (i === editingIndex ? { ...entry, text: editText.trim() } : entry))
          : comments
        const outgoing = carried === null ? base : [...base, carried]

        if (verdict === 'accept' && !selected) {
          setError(t('comment.chooseVariant'))
          return
        }
        if ((verdict === 'revise' || verdict === 'reject') && outgoing.length === 0 && note.trim() === '') {
          setError(t('comment.needsText'))
          return
        }
        setPending(verdict)
        setError(null)
        try {
          const body = { roundId: round.id, verdict, selected, comments: outgoing, note }
          const result = await api('/decide', { method: 'POST', body: JSON.stringify(body) })
          if (carried !== null || rewritten) {
            setPendingAnchor(null)
            setCommentText('')
            setEditingIndex(null)
            setEditText('')
          }
          // The decision is the host's now; the draft that fed it is spent.
          forgetDraft(round.id)
          setDone(true)
          props.onSent(result.result, round)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setPending(null)
        }
      }

      /**
       * One cell of the round's verdict bar. Only the cell you pressed says it is
       * working, and it says it in its own letters: nothing is added beside the label,
       * so the row cannot rewrap under the pointer.
       * @param {string} verdict - the verb this button submits.
       * @param {object} style - its resting style, which sets its place in the ink ladder.
       * @param {string} label - its text.
       * @param {boolean} [unavailable] - true when this verb has no object to act on.
       * @returns {object} the button node.
       */
      function verbButton(verdict, style, label, unavailable) {
        const working = pending === verdict
        const off = disabled || unavailable === true
        return h(
          'button',
          {
            type: 'button',
            'data-busy': working ? 'true' : undefined,
            // Working is not unavailable: the button keeps full opacity and says so
            // with a progress cursor. It has to be said here, because the disabled
            // style it also carries is inline, and an inline declaration is what a
            // stylesheet rule cannot reach.
            style: working ? { ...style, cursor: 'progress' } : off ? { ...style, ...buttonDisabled } : style,
            onClick: () => submit(verdict),
            disabled: off,
          },
          h('span', { className: 'clarity-verb-label' }, label),
        )
      }

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { style: annotationBar },
          h(
            'button',
            {
              type: 'button',
              'data-tone': annotate ? 'primary' : undefined,
              style: annotate ? { ...buttonPrimary, padding: '2px 8px' } : { ...buttonBase, padding: '2px 8px' },
              'aria-pressed': annotate,
              onClick: () => setAnnotate((current) => !current),
              disabled,
            },
            annotate ? t('annotate.on') : t('annotate.off'),
          ),
          pendingAnchor
            ? h(
                'span',
                { style: { color: 'var(--dsw-alias-label-secondary)' } },
                t('annotate.anchored', { anchor: anchorLabel(pendingAnchor.anchor) }),
              )
            : annotate
              ? h(
                  'span',
                  { style: { color: 'var(--dsw-alias-label-secondary)' } },
                  t('annotate.hint'),
                )
              : h('span', { style: { color: MUTED } }, t('annotate.offHint')),
        ),
        h(
          'div',
          { style: variantGrid },
          round.variants.map((variant) =>
            h(
              'div',
              {
                key: variant.id,
                role: 'button',
                tabIndex: 0,
                className: 'clarity-card',
                'aria-pressed': selected === variant.id,
                // The ring, the lift and the header tint are the stylesheet's: it
                // owns every state that a click changes, so they cannot drift.
                style: variantCard,
                onClick: () => {
                  if (!disabled) setSelected(variant.id)
                },
                onKeyDown: (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    if (!disabled) setSelected(variant.id)
                  }
                },
              },
              h(
                'div',
                { className: 'clarity-vhead', style: vhead },
                h('span', { className: 'clarity-radio', style: radio }, selected === variant.id ? '●' : '○'),
                h('span', { style: vlabel }, variant.label),
              ),
              variant.source ? h('div', { style: sourceLine, title: variant.source }, variant.source) : null,
              h('iframe', {
                ref: (node) => {
                  if (node) frameRefs.current.set(variant.id, node)
                  else frameRefs.current.delete(variant.id)
                },
                srcDoc: withBridge(variant.html, variant.id),
                sandbox: 'allow-scripts',
                title: variant.label,
                style: annotate ? { ...frame, cursor: 'crosshair' } : frame,
                onLoad: (event) => postMode(event.currentTarget),
              }),
              variant.note ? h('div', { style: { ...fidelity, color: 'var(--dsw-alias-label-secondary)' } }, variant.note) : null,
              h(Advice, { variant }),
              h(Fidelity, { variant }),
            ),
          ),
        ),
        h(
          'div',
          { style: section },
          h(
            'div',
            { style: sectionTitle },
            t('comments.title'),
            comments.length === 0 ? null : h('span', { style: countChip }, String(comments.length)),
          ),
          pendingAnchor
            ? h(
                'div',
                { style: { ...card, gap: '3px', padding: '6px 8px', borderColor: BRAND } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                  h('span', { style: eyebrow }, t('comments.commentingOn')),
                  h('span', { style: anchorTag }, anchorLabel(pendingAnchor.anchor)),
                  h(
                    'button',
                    {
                      type: 'button',
                      style: linkButton,
                      onClick: () => setPendingAnchor(null),
                      disabled,
                    },
                    t('comments.clear'),
                  ),
                ),
                h('div', { style: { color: MUTED, fontSize: '10px' } }, variantLabel(round, pendingAnchor.variantId)),
              )
            : null,
          // An empty list draws no paragraph: the annotation bar already says how a
          // comment starts, and the composer under it is the invitation.
          comments.length === 0
            ? pendingAnchor
              ? h('div', { style: { color: MUTED } }, t('comments.emptyAnchored'))
              : null
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                comments.map((comment, index) => {
                  const editing = editingIndex === index
                  return h(
                    'div',
                    {
                      key: String(index),
                      className: 'clarity-row',
                      // Only the row this session just added rises into place; a
                      // draft read back on reload arrives with the round, not one
                      // row at a time.
                      'data-new': index === lastAdded ? 'true' : undefined,
                      style: editing ? commentItem : { ...commentItem, cursor: 'pointer' },
                      title: editing ? undefined : t('comments.showSpot'),
                      onClick: editing ? undefined : () => focusComment(comment),
                    },
                    h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: '1px', flex: 1, minWidth: 0 } },
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' } },
                        h('span', { style: commentVariant }, variantLabel(round, comment.variantId)),
                        h('span', { style: { color: MUTED, fontSize: '10px' } }, anchorLabel(comment.anchor)),
                      ),
                      editing
                        ? h('textarea', {
                            value: editText,
                            rows: 2,
                            autoFocus: true,
                            onChange: (event) => setEditText(event.target.value),
                            onKeyDown: (event) => {
                              // Esc drops the edit; Ctrl/Cmd+Enter saves it.
                              if (event.key === 'Escape') {
                                event.preventDefault()
                                cancelEdit()
                              }
                              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                event.preventDefault()
                                saveEdit()
                              }
                            },
                            style: { ...input, minHeight: '44px', resize: 'vertical', lineHeight: '18px' },
                            disabled,
                          })
                        : h('span', { style: { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' } }, comment.text),
                      editing
                        ? h(
                            'div',
                            { style: { display: 'flex', gap: '4px', justifyContent: 'flex-end', marginTop: '2px' } },
                            h(
                              'button',
                              {
                                type: 'button',
                                style: disabled ? { ...buttonBase, ...buttonDisabled } : buttonBase,
                                onClick: cancelEdit,
                                disabled,
                              },
                              t('comments.cancelEdit'),
                            ),
                            h(
                              'button',
                              {
                                type: 'button',
                                'data-tone': 'primary',
                                style: disabled ? { ...buttonPrimary, ...buttonDisabled } : buttonPrimary,
                                onClick: saveEdit,
                                disabled,
                              },
                              t('comments.save'),
                            ),
                          )
                        : null,
                    ),
                    editing
                      ? null
                      : h(
                          'div',
                          { style: { display: 'flex', flex: 'none', alignItems: 'flex-start', gap: '2px' } },
                          h(
                            'button',
                            {
                              type: 'button',
                              title: t('comments.edit'),
                              style: { ...buttonBase, padding: '0 4px', border: 0, background: 'transparent', color: MUTED },
                              onClick: (event) => {
                                event.stopPropagation()
                                beginEdit(index)
                              },
                              disabled,
                            },
                            t('comments.edit'),
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              title: t('comments.remove'),
                              style: { ...buttonBase, padding: '0 4px', border: 0, background: 'transparent', color: MUTED },
                              onClick: (event) => {
                                event.stopPropagation()
                                removeComment(index)
                              },
                              disabled,
                            },
                            '×',
                          ),
                        ),
                  )
                }),
              ),
          h(
            'div',
            { style: { display: 'flex', gap: '4px', alignItems: 'flex-end', flexWrap: 'wrap' } },
            pendingAnchor
              ? null
              : h(
                  'div',
                  { style: chipRow, role: 'group', 'aria-label': t('comments.onVariant') },
                  round.variants.map((variant) =>
                    h(
                      'button',
                      {
                        key: variant.id,
                        type: 'button',
                        style: commentVariantId === variant.id ? chipOn : chip,
                        'aria-pressed': commentVariantId === variant.id,
                        title: variant.label,
                        onClick: () => setCommentVariantId(variant.id),
                        disabled,
                      },
                      variant.id.toUpperCase(),
                    ),
                  ),
                ),
            h('textarea', {
              ref: composerRef,
              value: commentText,
              rows: 2,
              onChange: (event) => setCommentText(event.target.value),
              onKeyDown: (event) => {
                // Enter writes a new line; Ctrl/Cmd+Enter adds the comment.
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault()
                  addComment()
                }
              },
              placeholder: pendingAnchor
                ? t('composer.placeholderAnchored')
                : t('composer.placeholder'),
              style: { ...input, flex: '1 1 160px', width: 'auto', minHeight: '44px', resize: 'vertical', lineHeight: '18px' },
              disabled,
            }),
            h(
              'button',
              { type: 'button', style: disabled ? { ...buttonBase, ...buttonDisabled } : buttonBase, onClick: addComment, disabled },
              t('composer.add'),
            ),
          ),
        ),
        h(
          'div',
          { style: section },
          h('label', { style: sectionTitle, htmlFor: 'clarity-note' }, t('note.label')),
          h('textarea', {
            id: 'clarity-note',
            value: note,
            onChange: (event) => setNote(event.target.value),
            rows: 2,
            placeholder: t('note.placeholder'),
            style: { ...input, resize: 'vertical', minHeight: '40px' },
            disabled,
          }),
        ),
        error ? h('div', { style: errorText, role: 'alert' }, error) : null,
        h(
          'div',
          { style: actions },
          h(
            'div',
            { className: 'clarity-seg', style: seg, role: 'group', 'aria-label': t('bubble.label') },
            verbButton(
              'accept',
              selected ? { ...segFirst, ...segHeavy } : segFirst,
              selected ? `${t('action.accept')} ${selected.toUpperCase()}` : t('action.accept'),
              !selected,
            ),
            verbButton('revise', segCell, selected ? `${t('action.revise')} ${selected.toUpperCase()}` : t('action.revise')),
            verbButton('reject', { ...segCell, ...segLight }, t('action.rejectAll', { variants: round.variants.map((variant) => variant.id.toUpperCase()).join('&') })),
          ),
          verbButton('cancel', buttonQuiet, t('action.cancel')),
        ),
      )
    }

    function TestView(props) {
      const round = props.round
      const prepared = round.prepared && typeof round.prepared.command === 'string' ? round.prepared : null
      // The tab never runs anything: `runThis` is a line the user copies into a
      // terminal. Whoever starts the process owns it, so the round records no
      // start, no output, and no stop.
      const runThis = typeof round.runThis === 'string' && round.runThis !== '' ? round.runThis : null
      const [phase, setPhase] = React.useState('ready')
      const [observed, setObserved] = React.useState('')
      const [shots, setShots] = React.useState([])
      const [selectedShot, setSelectedShot] = React.useState(0)
      // Which verb is in flight, if any: the pressed button is the one that says it is
      // working, the other two simply go quiet.
      const [pending, setPending] = React.useState(null)
      // Sent from this view; the panel turns the gate into its record.
      const [done, setDone] = React.useState(false)
      const busy = pending !== null
      const [error, setError] = React.useState(null)
      const [copied, setCopied] = React.useState(false)
      const fileRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const disabled = busy || done
      const activeShot = Math.min(selectedShot, Math.max(0, shots.length - 1))

      // Up to four PNG/JPEG/WebP files, kept as data URLs until the test is sent.
      function addShots(files) {
        const list = Array.from(files || []).filter(
          (file) => /^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= 8 * 1024 * 1024,
        )
        if (list.length === 0) return
        setSelectedShot(shots.length + list.length - 1)
        for (const file of list) {
          const reader = new FileReader()
          reader.onload = () => {
            if (typeof reader.result !== 'string') return
            setShots((previous) =>
              previous.length >= 4
                ? previous
                : [...previous, { name: file.name || 'screenshot.png', dataUrl: reader.result }],
            )
          }
          reader.readAsDataURL(file)
        }
      }

      function removeShot(index) {
        setShots((previous) => previous.filter((_, position) => position !== index))
        setSelectedShot((current) => Math.max(0, Math.min(current, shots.length - 2)))
      }

      /** A pasted image arrives either as a File or as a file item, depending on the source. */
      function clipboardImages(data) {
        if (!data) return []
        const files = []
        if (data.files && data.files.length > 0) {
          files.push(...data.files)
        } else if (data.items) {
          for (const item of data.items) {
            if (item.kind !== 'file') continue
            const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null
            if (file) files.push(file)
          }
        }
        return files.filter((file) => /^image\//.test(file.type))
      }

      // Paste is scoped to this panel: the harness installs its own document
      // drop target, and the chat composer owns pastes outside this tab.
      React.useEffect(() => {
        if (phase !== 'observe' || disabled) return undefined
        const onPaste = (event) => {
          const root = panelRef.current
          if (!root) return
          const active = typeof document === 'undefined' ? null : document.activeElement
          const inside =
            (event.target && root.contains(event.target)) || (active && root.contains(active))
          if (!inside) return
          const files = clipboardImages(event.clipboardData)
          if (files.length === 0) return
          event.preventDefault()
          addShots(files)
        }
        document.addEventListener('paste', onPaste)
        return () => document.removeEventListener('paste', onPaste)
      })

      async function submit(verdict) {
        // A failure has to say what was seen; cancelling records no verdict at all.
        if (verdict === 'fail' && observed.trim() === '') {
          setError(t('test.needsObservation'))
          return
        }
        setPending(verdict)
        setError(null)
        try {
          const body = {
            roundId: round.id,
            verdict,
            // An empty box means "no observation", so it is left out rather than
            // sent as '': the route treats a present-but-empty field as a bad
            // argument, and a pass or a cancel is allowed to carry none. Blank
            // counts, not just '' — the `fail` guard above already trims.
            ...(observed.trim() === '' ? {} : { observed }),
            screenshots: shots.map((shot) => ({ name: shot.name, dataUrl: shot.dataUrl })),
          }
          const result = await api('/test', { method: 'POST', body: JSON.stringify(body) })
          setDone(true)
          props.onSent(result.result, round)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setPending(null)
        }
      }

      /**
       * One cell of the test's verdict bar. The one you pressed says it is working in
       * its own letters; the other only goes quiet, because it is not.
       * @param {string} verdict - the verb this button submits.
       * @param {object} style - its resting style, which sets its place in the ink ladder.
       * @param {string} label - its text.
       * @returns {object} the button node.
       */
      function verbButton(verdict, style, label) {
        const working = pending === verdict
        return h(
          'button',
          {
            type: 'button',
            'data-busy': working ? 'true' : undefined,
            // The greying that disables the other one is inline, so "working" is said
            // inline here too — a stylesheet rule could not reach it.
            style: working ? { ...style, cursor: 'progress' } : disabled ? { ...style, ...buttonDisabled } : style,
            onClick: () => submit(verdict),
            disabled,
          },
          h('span', { className: 'clarity-verb-label' }, label),
        )
      }

      /** Put the command on the clipboard; the user runs it, the tab never does. */
      async function copyRun() {
        if (runThis === null) return
        if (typeof navigator === 'undefined' || !navigator.clipboard) return
        try {
          await navigator.clipboard.writeText(runThis)
          setCopied(true)
        } catch {
          setCopied(false)
        }
      }

      // The build and the command stay on screen in both phases: once you are
      // looking at the app, the line tells you which build you are looking at.
      const preparedBlock = h(
        'div',
        { style: section },
        prepared
          ? h(
              'div',
              { style: preparedLine },
              t('test.prepared'),
              h('b', null, clock(prepared.builtAt)),
              ' · ',
              h('b', null, prepared.command),
            )
          : h('div', { style: preparedLine }, t('test.noPrepared')),
        runThis === null
          ? null
          : h(
              'div',
              { style: { ...preparedLine, display: 'flex', gap: '8px', alignItems: 'baseline', flexWrap: 'wrap' } },
              t('test.run'),
              h('code', { style: { overflowWrap: 'anywhere' } }, runThis),
              h('button', { type: 'button', style: linkButton, onClick: copyRun }, copied ? t('test.copied') : t('test.copy')),
            ),
      )

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { style: card },
          h('div', { style: sectionTitle }, t('test.preconditions')),
          h('ul', { style: list }, round.scenario.preconditions.map((item, index) => h('li', { key: String(index) }, item))),
          h('div', { style: sectionTitle }, t('test.steps')),
          h('ol', { style: list }, round.scenario.steps.map((item, index) => h('li', { key: String(index) }, item))),
          h('div', { style: sectionTitle }, t('test.expected')),
          h('ul', { style: list }, round.scenario.expected.map((item, index) => h('li', { key: String(index) }, item))),
          h('div', { style: sectionTitle }, t('test.failure')),
          h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } }, round.scenario.failureSignature),
          h('div', { style: sectionTitle }, t('test.rollback')),
          h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } }, round.scenario.rollback),
        ),
        phase === 'ready'
          ? h(
              'div',
              { style: section },
              preparedBlock,
              h(
                'button',
                {
                  type: 'button',
                  'data-tone': 'primary',
                  style: disabled ? { ...buttonPrimary, ...buttonDisabled } : buttonPrimary,
                  onClick: () => setPhase('observe'),
                  disabled,
                },
                t('test.ready'),
              ),
            )
          : h(
              'div',
              { style: section, ref: panelRef },
              preparedBlock,
              h('div', { style: sectionTitle }, t('test.observed')),
              h('textarea', {
                value: observed,
                onChange: (event) => setObserved(event.target.value),
                rows: 3,
                placeholder: t('test.observedPlaceholder'),
                style: { ...input, resize: 'vertical', minHeight: '52px' },
                disabled,
              }),
              h(
                'div',
                {
                  style: { marginTop: '10px' },
                  // The harness listens for files on `document` and would also add
                  // them to the chat composer, so stop the event at this zone.
                  onDragEnter: (event) => {
                    event.preventDefault()
                    event.stopPropagation()
                  },
                  onDragOver: (event) => {
                    event.preventDefault()
                    event.stopPropagation()
                  },
                  onDrop: (event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    addShots(event.dataTransfer.files)
                  },
                },
                h(
                  'div',
                  { style: sectionTitle },
                  shots.length === 0 ? t('test.screenshot') : t('test.screenshotOf', { index: activeShot + 1, total: shots.length }),
                ),
                shots.length === 0
                  ? null
                  : h('img', {
                      alt: '',
                      src: shots[activeShot].dataUrl,
                      style: {
                        width: '100%',
                        maxHeight: '220px',
                        objectFit: 'contain',
                        display: 'block',
                        border: HAIRLINE,
                        borderRadius: '6px',
                        background: 'var(--dsw-alias-bg-base)',
                      },
                    }),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap', alignItems: 'center' } },
                  shots.map((shot, index) =>
                    h(
                      'button',
                      {
                        key: shot.name + String(index),
                        type: 'button',
                        title: shot.name,
                        'aria-label': `Show screenshot ${index + 1}`,
                        onClick: () => setSelectedShot(index),
                        style: {
                          width: '46px',
                          height: '34px',
                          padding: 0,
                          overflow: 'hidden',
                          borderRadius: '5px',
                          cursor: 'pointer',
                          background: 'transparent',
                          border: index === activeShot ? '2px solid var(--dsw-alias-label-primary)' : HAIRLINE,
                        },
                      },
                      h('img', {
                        src: shot.dataUrl,
                        alt: '',
                        style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
                      }),
                    ),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      'aria-label': t('test.addScreenshot'),
                      style: { ...buttonBase, width: '46px', height: '34px', padding: 0 },
                      onClick: () => fileRef.current && fileRef.current.click(),
                    },
                    '+',
                  ),
                  h('input', {
                    ref: fileRef,
                    type: 'file',
                    accept: 'image/png,image/jpeg,image/webp',
                    multiple: true,
                    style: { display: 'none' },
                    onChange: (event) => {
                      addShots(event.target.files)
                      event.target.value = ''
                    },
                  }),
                ),
                shots.length === 0
                  ? null
                  : h(
                      'button',
                      {
                        type: 'button',
                        style: { ...linkButton, color: MUTED, marginTop: '4px' },
                        onClick: () => removeShot(activeShot),
                      },
                      t('test.remove'),
                    ),
                h(
                  'div',
                  { style: { color: MUTED, fontSize: '10px', marginTop: '4px' } },
                  t('test.dropHint'),
                ),
              ),
              error ? h('div', { style: errorText, role: 'alert' }, error) : null,
              h(
                'div',
                { style: actions },
                h(
                  'div',
                  { className: 'clarity-seg', style: seg, role: 'group', 'aria-label': t('bubble.label') },
                  verbButton('pass', { ...segFirst, ...segHeavy }, t('test.pass')),
                  verbButton('fail', { ...segCell, ...segLight }, t('test.fail')),
                ),
                verbButton('cancel', buttonQuiet, t('test.cancel')),
              ),
            ),
      )
    }

    const roundFeed = {
      listeners: new Set(),
      subscribe(listener) {
        roundFeed.listeners.add(listener)
        return () => roundFeed.listeners.delete(listener)
      },
      publish() {
        for (const listener of [...roundFeed.listeners]) {
          try {
            listener()
          } catch {
            // One panel failing must not silence the others.
          }
        }
      },
    }

    // What the history read listens to. It is deliberately narrower than
    // `roundFeed`: a round opening writes nothing to the log, so re-reading the
    // corpus for it would be a fifty-session walk that can only answer what the
    // screen already knows. A settlement (`decided` / `tested`), a reconnect
    // (`open`) and the first screen do change the answer.
    const historyFeed = {
      listeners: new Set(),
      subscribe(listener) {
        historyFeed.listeners.add(listener)
        return () => historyFeed.listeners.delete(listener)
      },
      publish() {
        for (const listener of [...historyFeed.listeners]) {
          try {
            listener()
          } catch {
            // One panel failing must not silence the others.
          }
        }
      },
    }

    // The conversation service, when the composition has one. The arena in
    // `apply` sets it; the tab body reads it for its history. A composition
    // without it keeps the tab and loses only the records — the open rounds
    // still come from the host.
    let conversation = null
    const historySources = new Map()

    /**
     * The chat snapshot of one conversation, or null where there is none.
     *
     * A hit is the session's source and stays cached. A miss is **not** cached:
     * `binding` throws for a session the seat has not adopted yet, and a remembered
     * miss is what turned the panel's bounded retry into a no-op — every retry
     * reopened the same "not yet" answer without asking again.
     */
    function historySourceFor(sessionId) {
      if (conversation === null || typeof conversation.binding !== 'function') return null
      const cached = historySources.get(sessionId)
      if (cached !== undefined) return cached
      let source = null
      try {
        const bound = conversation.binding(sessionId)
        const target = bound && typeof bound.target === 'function' ? bound.target('chat') : null
        if (target && typeof target.getSnapshot === 'function' && typeof target.subscribe === 'function') source = target
      } catch {
        // Not bound yet: an empty history, never an error.
      }
      if (source !== null) historySources.set(sessionId, source)
      return source
    }

    // -------------------------------------------------------------------------
    // History
    //
    // A round's durable record is the decision in the session log, folded by
    // `decisionNode` into the same node the transcript bubble draws. The tab's
    // history is that fold, read back: nothing here is stored a second time, so
    // a reload, a restart and next month all read the same record (round 0030).
    // The host's own copy of a round it has just settled stands in only until
    // the log lands — the one breath between `decided` and `tool/result`.
    // -------------------------------------------------------------------------

    /**
     * The settled records of one conversation, oldest first, from the chat
     * snapshot. Memoised on the snapshot: the panel re-reads it on every chat
     * change, and `values()` walks every node.
     */
    const recordCache = { snapshot: null, records: [] }
    function recordsFromChat(snapshot) {
      if (recordCache.snapshot === snapshot) return recordCache.records
      const records = []
      const store = snapshot && snapshot.nodes
      if (store && typeof store.values === 'function') {
        for (const node of store.values()) {
          const data = node && node.data
          if (!node || node.kind !== NODE_KIND || !data || typeof data.roundId !== 'string') continue
          records.push(data)
        }
      }
      records.sort((a, b) => (a.time || 0) - (b.time || 0))
      recordCache.snapshot = snapshot
      recordCache.records = records
      return records
    }

    /**
     * The host's history for one conversation: itself and its subagent
     * descendants, root first, each already folded to clarity call/result events.
     *
     * A restart, a refresh, and a chat window that never loaded this session all
     * leave the tab with nothing in the log to fold. This route is the way back:
     * same origin, so the cookie is the owner proof, and one read answers the
     * whole tree. A 404 is the honest "no such conversation" and reads as an
     * empty history; anything else is thrown so the caller can decide. A host
     * without `fetch` — a test bench, an older embedding — is empty too, never a
     * panel that throws on mount.
     *
     * @param {string} sessionId - the conversation whose history to read.
     * @param {AbortSignal} [signal] - cancelled when the panel unmounts.
     * @returns {Promise<object[]>} the sessions, each with its events.
     */
    async function historyOf(sessionId, signal) {
      if (typeof fetch !== 'function') return []
      const response = await fetch(HISTORY_ROUTE + '?sessionId=' + encodeURIComponent(sessionId), {
        signal,
        headers: { accept: 'application/json' },
      })
      if (!response.ok) {
        if (response.status === 404) return []
        throw new Error(`history failed (${response.status})`)
      }
      const body = await response.json().catch(() => null)
      if (!body || !Array.isArray(body.sessions)) return []
      return body.sessions
    }

    /**
     * Fold the host's events into the records the tab reads back.
     *
     * Each session is folded on its own, through the very definition the
     * transcript row uses: one `Map` of call id per round, `start` to open a
     * context and `update` to settle it. A non-blocking round arrives as its
     * pending result followed by the final the host wrote back, so the second
     * update is what draws the row — the first leaves it unset, exactly as the
     * fold does. Only a node the fold would have drawn becomes a record: pending,
     * cancelled, errored and kind-mismatched results stay out, which is what
     * keeps the strip's numbering equal to the transcript's.
     *
     * @param {object[]} sessions - the route's `sessions` array, root first.
     * @returns {object[]} the settled records, oldest first, one per round id.
     */
    function historyFold(sessions) {
      const records = []
      const seen = new Set()
      for (const session of Array.isArray(sessions) ? sessions : []) {
        if (!session || typeof session !== 'object') continue
        if (typeof session.sessionId !== 'string' || !Array.isArray(session.events)) continue
        const rounds = new Map()
        for (const event of session.events) {
          const match = decisionNode.match(event)
          if (match === null) continue
          if (match.role === 'start') {
            const start = { ...match, event, location: { kind: 'unresolved' } }
            const context = {
              key: 'clarity-round/' + match.id,
              id: match.id,
              start,
              matches: [start],
              current: new Map(),
            }
            rounds.set(match.id, { context, state: decisionNode.start(context, start) })
            continue
          }
          if (match.role !== 'update') continue
          const entry = rounds.get(match.id)
          // A result whose call this session never carried: the fold leaves it
          // pending too, so there is nothing to draw.
          if (entry === undefined) continue
          const applied = { ...match, event, location: { kind: 'unresolved' } }
          entry.state = decisionNode.update({ ...entry.context, state: entry.state }, applied)
          const node = decisionNode.buildViewNode({ ...entry.context, state: entry.state })
          if (!node || !node.data || typeof node.data.roundId !== 'string') continue
          if (seen.has(node.data.roundId)) continue
          seen.add(node.data.roundId)
          records.push({
            ...node.data,
            sessionId: session.sessionId,
            sessionOrigin: session.origin,
            // The tab the user sees is the root one; a child's record says so.
            fromSubagent: session.origin === 'subagent',
          })
        }
      }
      records.sort((a, b) => (a.openedAt ?? a.time ?? 0) - (b.openedAt ?? b.time ?? 0))
      return records
    }

    /**
     * The host's round, shaped as the fold would have shaped it.
     *
     * Used only for a round the host settled a moment ago, before the log has
     * it; once the log lands, the log's record wins and this one is dropped.
     */
    function recordFromHost(round) {
      const result = (round && round.result) || {}
      const test = round.kind === 'test'
      const data = {
        kind: test ? 'test' : 'decision',
        roundId: round.id,
        verdict: typeof result.verdict === 'string' ? result.verdict : '',
        selected: typeof result.selected === 'string' ? result.selected : '',
        time: typeof round.createdAt === 'number' ? round.createdAt : 0,
        // The number a round is named by counts from when it opened, so a host
        // copy and a log record place it in the same seat.
        openedAt: round.createdAt,
      }
      if (test) {
        data.candidate = typeof round.candidate === 'string' ? round.candidate : ''
        data.observed = typeof result.observed === 'string' ? result.observed : ''
        data.shots = shotPaths(result.screenshots)
      } else {
        const advice = adviceOf(round.variants)
        const labels = {}
        for (const variant of advice) labels[variant.id] = variant.label
        data.decision = round.decision
        data.context = typeof round.context === 'string' ? round.context : ''
        data.variants = advice
        data.variantLabel = data.verdict === 'reject' ? '' : labelOf(labels, data.selected)
        data.comments = commentsOf(result.comments)
        data.note = typeof result.note === 'string' ? result.note : ''
      }
      return data
    }

    /**
     * The log's records, the host's history and the host's stand-ins, oldest
     * first; a duplicate keeps the first of the three, so the log wins and the
     * history wins over the stand-in.
     *
     * Three sources because the tab is filled from three directions: the chat
     * snapshot for this conversation, the host's route for a restart or a chat
     * window that never loaded, and the copy the host still holds for the one
     * breath between `decided` and `tool/result`.
     */
    function mergeRecords(log, history, standIns) {
      const records = []
      const seen = new Set()
      const take = (list) => {
        for (const record of Array.isArray(list) ? list : []) {
          if (!record || typeof record.roundId !== 'string' || seen.has(record.roundId)) continue
          seen.add(record.roundId)
          records.push(record)
        }
      }
      take(log)
      take(history)
      take(standIns ? [...standIns.values()].map((round) => recordFromHost(round)) : [])
      records.sort((a, b) => (a.openedAt ?? a.time ?? 0) - (b.openedAt ?? b.time ?? 0))
      return records
    }

    /**
     * Whether a round belongs to one conversation.
     *
     * A subagent's round belongs to the subagent that opened it and to every
     * conversation above it: the tab the user actually sees is the root one, so
     * a child's round has to be answerable there too. `/decide` still names only
     * the round id.
     */
    function belongsTo(round, sessionId) {
      if (round === null || typeof round !== 'object') return false
      if (typeof sessionId !== 'string' || sessionId === '') return false
      if (round.sessionId === sessionId) return true
      const lineage = round.session !== null && typeof round.session === 'object' ? round.session.lineage : null
      return Array.isArray(lineage) && lineage.includes(sessionId)
    }

    /**
     * The conversation whose row should carry the waiting mark.
     *
     * A subagent's session has no row of its own in the sidebar, so the root of
     * its lineage is the row the user can actually see.
     */
    function visibleSessionOf(round) {
      const lineage = round && round.session && Array.isArray(round.session.lineage) ? round.session.lineage : []
      if (lineage.length > 0) return lineage[0]
      return round && typeof round.sessionId === 'string' ? round.sessionId : ''
    }

    /** The open round the cursor names, or else the newest open round of the conversation. */
    function pickOpen(rounds, sessionId, cursor) {
      let newest = null
      for (const round of Array.isArray(rounds) ? rounds : []) {
        if (!round || typeof round.id !== 'string' || !belongsTo(round, sessionId) || round.status !== 'open') continue
        if (cursor !== undefined && round.id === cursor) return round
        if (newest === null || (round.createdAt || 0) >= (newest.createdAt || 0)) newest = round
      }
      return newest
    }

    /**
     * A settled round, read back: what was asked, what was advised and what it
     * cost, what was chosen and what was said about it. Reading is all it does.
     *
     * There is no artifact in it: the log never held the HTML, and the file the
     * advice names is the record (round 0002's rule), so its path is shown.
     */
    function RecordView(props) {
      const record = props.record
      const isTest = record.kind === 'test'
      const cancelled = record.verdict === ''
      const word = cancelled ? t('state.roundCancelled') : verdictWord(record.verdict)
      const kept = record.verdict === 'accept' || record.verdict === 'pass'
      const labels = {}
      for (const variant of record.variants || []) labels[variant.id] = variant.label
      const chosen = record.selected ? t('state.selected', { selected: labelOf(labels, record.selected) }) : ''
      const comments = Array.isArray(record.comments) ? record.comments : []
      const shots = Array.isArray(record.shots) ? record.shots : []

      const body = [
        h(
          'div',
          { key: 'verdict', style: { ...card, borderColor: kept ? 'var(--dsw-alias-state-success-primary)' : HAIRLINE } },
          h('div', { style: { fontWeight: 600, color: kept ? successText.color : undefined } }, t('state.verdict', { verdict: word }) + chosen),
          h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } }, stamp(record.time)),
        ),
      ]
      // A verdict the host rebuilt from the job's detail has no variant and no
      // comments of its own. It is still drawn — losing the whole decision is
      // worse — but it says what it does not have.
      if (record.partial) {
        body.push(h('div', { key: 'partial', style: { color: MUTED, fontSize: '10px', lineHeight: '15px' } }, t('record.partial')))
      }
      if (!isTest) {
        for (const variant of record.variants || []) {
          body.push(
            h(
              'div',
              { key: 'variant-' + variant.id, style: card },
              h(
                'div',
                { style: vhead },
                // The radio says which one was taken; it is not a control here.
                h('span', { style: radio, 'aria-hidden': true }, record.selected === variant.id ? '●' : '○'),
                h('span', { style: vlabel }, variant.label),
              ),
              variant.path ? h('div', { style: sourceLine, title: variant.path }, variant.path) : null,
              variant.note ? h('div', { style: { ...fidelity, color: 'var(--dsw-alias-label-secondary)' } }, variant.note) : null,
              h(Advice, { variant }),
              h(Fidelity, { variant }),
            ),
          )
        }
      }
      if (record.observed) {
        body.push(
          h('div', { key: 'observed', style: section }, h('div', { style: sectionTitle }, t('record.observed')), h('div', { style: readText }, record.observed)),
        )
      }
      if (comments.length > 0) {
        body.push(
          h(
            'div',
            { key: 'comments', style: section },
            h('div', { style: sectionTitle }, t('comments.title'), h('span', { style: countChip }, String(comments.length))),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
              comments.map((comment, index) =>
                h(
                  'div',
                  { key: String(index), style: commentItem },
                  h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: '1px', flex: 1, minWidth: 0 } },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' } },
                      comment.variantId ? h('span', { style: commentVariant }, labelOf(labels, comment.variantId)) : null,
                      h('span', { style: { color: MUTED, fontSize: '10px' } }, anchorLabel(comment.anchor)),
                    ),
                    h('span', { style: readText }, comment.text),
                  ),
                ),
              ),
            ),
          ),
        )
      }
      if (record.note) {
        body.push(
          h('div', { key: 'note', style: section }, h('div', { style: sectionTitle }, t('bubble.note')), h('div', { style: readText }, record.note)),
        )
      }
      if (shots.length > 0) {
        body.push(
          h(
            'div',
            { key: 'shots', style: section },
            h('div', { style: sectionTitle }, t('bubble.shots')),
            h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontFamily: MONO, fontSize: '10px', lineHeight: '15px' } },
              shots.map((path, index) => h('span', { key: String(index), style: { color: 'var(--dsw-alias-label-secondary)' }, title: path }, fileNameOf(path))),
            ),
          ),
        )
      }
      // The root carries the round id as its key, so the entrance plays once per
      // record and never on a re-render — the same law the live round follows.
      // Inside the panel the strip is already above it, so `inline` drops the
      // scope root and the padding; used alone it is still a whole screen.
      const inner = [
        h(Header, {
          round: {
            kind: record.kind,
            decision: record.decision,
            context: record.context,
            candidate: record.candidate,
            // A history record says where it came from; the live round carries
            // the same fact inside `session`.
            fromSubagent: record.fromSubagent,
          },
        }),
        ...body,
      ]
      if (props.inline) return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, inner)
      return h('div', { key: record.roundId, className: 'clarity-scope clarity-arrival', style: rootPadded }, inner)
    }

    // -------------------------------------------------------------------------
    // The strip, and the overview it ends at
    //
    // The strip is the tab's map of its own conversation: every round, numbered
    // in the order it happened, newest first, and whoever is waiting in front of
    // the settled ones. Round 0033 settled the numbering, 0032 the order, 0035
    // the overview pinned at its right end.
    // -------------------------------------------------------------------------

    const stripWrap = { display: 'flex', alignItems: 'center', gap: '6px', margin: '-2px 0 10px', minWidth: 0 }
    const stripRow = { display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', minWidth: 0 }
    const stripChip = {
      font: 'inherit',
      fontSize: '11px',
      lineHeight: '16px',
      flex: 'none',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '5px',
      height: '26px',
      padding: '0 9px',
      borderRadius: '99px',
      border: HAIRLINE,
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
      cursor: 'pointer',
      maxWidth: '240px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    }
    const stripChipOn = { ...stripChip, borderColor: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-label-primary)', fontWeight: 600 }
    const stripChipWait = { ...stripChip, borderColor: '#d4a72c', color: 'var(--dsw-alias-label-primary)' }
    const stripChipWaitOn = { ...stripChipWait, fontWeight: 600 }
    const stripDot = { flex: 'none', width: '6px', height: '6px', borderRadius: '50%' }

    /**
     * The strip's dot for one verdict.
     *
     * It used to paint everything except fail/reject in the success colour, so a
     * revise and a blocked gate both read as green while the record view treated
     * only accept and pass as kept. The two surfaces now agree.
     */
    function verdictTone(verdict) {
      if (verdict === 'accept' || verdict === 'pass') return 'var(--dsw-alias-state-success-primary)'
      if (verdict === 'fail' || verdict === 'reject') return ERROR
      if (verdict === 'revise' || verdict === 'blocked') return '#d4a72c'
      return MUTED
    }
    const stripNum = { color: MUTED, fontVariantNumeric: 'tabular-nums', fontWeight: 650 }
    const stripDivider = { flex: 'none', width: '0.5px', height: '18px', background: 'var(--dsw-alias-border-l2)' }
    const stripOverview = { ...stripChip, background: 'transparent', flex: 'none' }
    const overviewRow = { display: 'flex', flexDirection: 'column', gap: '1px', width: '100%', textAlign: 'left' }
    const overviewHead = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }
    const overviewBack = {
      font: 'inherit',
      fontSize: '10.5px',
      lineHeight: '16px',
      flex: 'none',
      height: '22px',
      padding: '0 7px',
      borderRadius: '99px',
      border: HAIRLINE,
      background: 'transparent',
      color: MUTED,
      cursor: 'pointer',
    }
    const overviewList = { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '10px' }
    const overviewItem = { display: 'flex', flexDirection: 'column', gap: '2px', width: '100%', textAlign: 'left' }
    const overviewQuestion = { fontSize: '11.5px', lineHeight: '17px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'normal' }
    const overviewMeta = { display: 'flex', gap: '6px', flexWrap: 'wrap', color: MUTED, fontSize: '10px', lineHeight: '15px' }
    // A comment reads as two things, so it is drawn as two: where it points, in
    // the muted small line, and what was said, in the user's own words. Joined by
    // a dash, the anchor and the sentence ran together as one grey line.
    const overviewCommentBlock = {
      display: 'flex',
      flexDirection: 'column',
      gap: '1px',
      marginTop: '4px',
      paddingLeft: '8px',
      borderLeft: '2px solid var(--dsw-alias-border-l2)',
    }
    const overviewCommentAnchor = { color: MUTED, fontSize: '10px', lineHeight: '15px' }
    const overviewCommentText = {
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '11px',
      lineHeight: '17px',
      overflowWrap: 'anywhere',
      whiteSpace: 'pre-wrap',
    }
    const overviewExport = { display: 'flex', gap: '6px', marginTop: '12px', paddingTop: '10px', borderTop: HAIRLINE }
    const exportButton = {
      font: 'inherit',
      fontSize: '12px',
      lineHeight: '18px',
      flex: '1 1 auto',
      height: '32px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      border: HAIRLINE,
      borderRadius: 'var(--dsw-radius-md)',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-primary)',
      cursor: 'pointer',
    }
    const exportPrimary = { ...exportButton, background: 'var(--dsw-alias-label-primary)', borderColor: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-bg-base)', fontWeight: 600 }

    /**
     * Every round of this conversation, oldest first, numbered from 1.
     *
     * The number is the name a round is pointed at by ("#03"), so it is assigned
     * once, over the log's records and the host's open rounds together, in time
     * order: a round keeps its number when it settles.
     */
    function entriesOf(records, rounds, sessionId) {
      const items = []
      const seen = new Set()
      for (const record of records) {
        if (seen.has(record.roundId)) continue
        seen.add(record.roundId)
        items.push({
          number: 0,
          kind: record.kind,
          roundId: record.roundId,
          question: record.kind === 'test' ? record.candidate : record.decision,
          verdict: record.verdict,
          // The number counts from when the round opened, not from when it was
          // answered: a subagent round opened first keeps `#1` when a later root
          // round settles before it.
          time: record.openedAt ?? record.time ?? 0,
          record,
        })
      }
      for (const round of Array.isArray(rounds) ? rounds : []) {
        if (!round || typeof round.id !== 'string' || !belongsTo(round, sessionId) || seen.has(round.id)) continue
        seen.add(round.id)
        items.push({
          number: 0,
          kind: round.kind,
          roundId: round.id,
          question: round.kind === 'test' ? round.candidate : round.decision,
          verdict: '',
          time: round.createdAt || 0,
          round,
        })
      }
      items.sort((a, b) => a.time - b.time)
      for (const [index, item] of items.entries()) item.number = index + 1
      return items
    }

    /** What the strip shows: whoever is waiting first, then the newest settled. */
    function stripOrder(items) {
      const waiting = items.filter((item) => item.round !== undefined).reverse()
      const settled = items.filter((item) => item.round === undefined).reverse()
      return waiting.concat(settled)
    }

    /** A strip cell's one line: the question itself, truncated. Never a summary. */
    function cellLabel(item) {
      return shortText(String(item.question || ''), 42)
    }

    /** The verdict as a word for a row or a report; a waiting round says so. */
    function entryWord(item) {
      if (item.round !== undefined) return t('strip.waiting')
      return verdictWord(item.verdict) || t('overview.cancelled')
    }

    /** The whole design process as Markdown: what the copy action writes. */
    function markdownOf(items) {
      const lines = ['# ' + t('overview.heading'), '']
      for (const item of items) {
        lines.push(`- **#${item.number}** ${entryWord(item)} · ${String(item.question || '')}`)
        const record = item.record
        // A rebuilt verdict is exported with the same caveat the tab draws.
        if (record && record.partial) lines.push('  - ' + t('record.partial'))
        if (record && record.kind !== 'test') {
          const labels = {}
          for (const variant of record.variants || []) labels[variant.id] = variant.label
          if (record.selected) lines.push('  - ' + t('overview.selected', { label: labelOf(labels, record.selected) }))
          for (const comment of Array.isArray(record.comments) ? record.comments : []) {
            lines.push('  - ' + anchorLabel(comment.anchor) + ' — ' + comment.text)
          }
          if (record.note) lines.push('  - ' + t('bubble.note') + ' — ' + record.note)
        }
        if (record && record.kind === 'test' && record.observed) lines.push('  - ' + record.observed)
      }
      return lines.join('\n')
    }

    /** One self-contained document, for the download action. */
    function reportHtmlOf(items, sessionId, exportedAt) {
      const escape = (value) =>
        String(value === undefined || value === null ? '' : value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
      const rows = items
        .map((item) => {
          const record = item.record
          const parts = [
            `<li><p class="q"><b>#${item.number}</b> ${escape(item.question)}</p>`,
            `<p class="m">${escape(entryWord(item))}</p>`,
          ]
          if (record && record.partial) parts.push(`<p class="c">${escape(t('record.partial'))}</p>`)
          if (record && record.kind !== 'test') {
            const labels = {}
            for (const variant of record.variants || []) labels[variant.id] = variant.label
            if (record.selected) parts.push(`<p class="m">${escape(t('overview.selected', { label: labelOf(labels, record.selected) }))}</p>`)
            for (const comment of Array.isArray(record.comments) ? record.comments : []) {
              parts.push(`<p class="c">${escape(anchorLabel(comment.anchor))} — ${escape(comment.text)}</p>`)
            }
            if (record.note) parts.push(`<p class="c">${escape(t('bubble.note'))} — ${escape(record.note)}</p>`)
          }
          if (record && record.kind === 'test' && record.observed) parts.push(`<p class="c">${escape(record.observed)}</p>`)
          parts.push('</li>')
          return parts.join('')
        })
        .join('\n')
      return [
        '<!doctype html><html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<title>' + escape(t('overview.heading')) + '</title>',
        '<style>body{margin:0;padding:28px 22px 40px;font:14px/22px ui-sans-serif,system-ui,"Segoe UI",sans-serif;color:#111}',
        'h1{margin:0 0 4px;font-size:22px;line-height:29px}p{margin:0}',
        '.meta{color:#666;font-size:12px;margin-bottom:18px}',
        'ol{list-style:none;margin:0;padding:0}',
        'li{padding:12px 0;border-bottom:1px solid #e6e8ec}',
        '.q{margin:0;font-weight:600}.m{margin:2px 0 0;color:#666;font-size:12px}',
        '.c{margin:4px 0 0;padding-left:9px;border-left:2px solid #e6e8ec;color:#333;font-size:13px}',
        '@media (prefers-color-scheme:dark){body{background:#151517;color:#f9fafb}.meta{color:#adb2b8}li{border-color:#2c2c2e}.m{color:#adb2b8}.c{border-color:#2c2c2e;color:#cfd3d6}}',
        '</style></head><body>',
        '<h1>' + escape(t('overview.heading')) + '</h1>',
        '<p class="meta">' + escape(t('overview.meta', { id: sessionId, at: exportedAt })) + '</p>',
        '<ol>' + rows + '</ol></body></html>',
      ].join('')
    }

    /** Write a document to the browser's download directory. */
    function downloadText(name, text, type) {
      try {
        if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return false
        const url = URL.createObjectURL(new Blob([text], { type: type }))
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = name
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 2_000)
        return true
      } catch {
        return false
      }
    }

    /** The strip: every round, newest first, waiting in front, overview pinned. */
    function Strip(props) {
      const items = props.items
      return h(
        'div',
        { style: stripWrap },
        h(
          'div',
          // A group of buttons: `role="listitem"` on a <button> replaces its button
          // role, so a screen reader announced "list item" and lost the only word
          // that says the thing acts.
          { style: stripRow, role: 'group', 'aria-label': t('strip.label') },
          items.map((item) => {
            const waiting = item.round !== undefined
            const current = item.roundId === props.current
            const style = waiting ? (current ? stripChipWaitOn : stripChipWait) : current ? stripChipOn : stripChip
            return h(
              'button',
              {
                key: item.roundId,
                type: 'button',
                style,
                title: String(item.question || ''),
                'aria-current': current ? 'true' : undefined,
                onClick: () => props.onOpen(item.roundId),
              },
              h('span', { style: { ...stripDot, background: waiting ? '#d4a72c' : verdictTone(item.verdict) } }),
              h('span', { style: stripNum }, '#' + item.number),
              h(
                'span',
                { style: { overflow: 'hidden', textOverflow: 'ellipsis' } },
                // Waiting is said in words as well as in the colour: a yellow ring
                // alone is not a label. Then the question itself, truncated.
                waiting ? t('strip.waiting') + ' · ' + cellLabel(item) : cellLabel(item),
              ),
            )
          }),
        ),
        h('span', { style: stripDivider }),
        h(
          'button',
          { type: 'button', style: stripOverview, title: t('overview.title'), onClick: props.onOverview },
          t('strip.overview'),
          h('span', { style: countChip }, String(items.length)),
        ),
      )
    }

    /** The overview: the whole design process, with what was said about each round. */
    function Overview(props) {
      const items = props.items
      const [copied, setCopied] = React.useState(false)
      const decided = items.filter((item) => item.round === undefined).length
      const waiting = items.length - decided
      const exportFrom = () => {
        const markdown = markdownOf(items)
        return {
          markdown,
          html: reportHtmlOf(items, props.sessionId, stamp(Date.now())),
        }
      }
      const copy = () => {
        const { markdown } = exportFrom()
        if (typeof navigator === 'undefined' || !navigator.clipboard) return
        Promise.resolve(navigator.clipboard.writeText(markdown))
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1_500)
          })
          .catch(() => {})
      }
      const download = () => {
        const { html } = exportFrom()
        downloadText('clarity-design-process.html', html, 'text/html;charset=utf-8')
      }
      return h(
        'div',
        { style: rootPadded },
        h(
          'div',
          { style: overviewHead },
          h('div', { style: eyebrow }, t('strip.overview')),
          h('button', { type: 'button', style: overviewBack, onClick: props.onBack }, t('overview.back')),
        ),
        h('h2', { style: title }, t('overview.title')),
        h('p', { style: { ...context, marginTop: '3px' } }, t('overview.count', { total: items.length })),
        h('p', { style: { ...context, marginTop: '2px' } }, t('overview.summary', { decided, waiting })),
        items.length === 0
          ? h('p', { style: { ...context, marginTop: '10px' } }, t('overview.empty'))
          : h(
              'div',
              { style: overviewList, role: 'list' },
              items.map((item) => {
                const record = item.record
                const labels = {}
                for (const variant of record && record.variants ? record.variants : []) labels[variant.id] = variant.label
                const comments = record && Array.isArray(record.comments) ? record.comments : []
                return h(
                  'div',
                  { key: item.roundId, role: 'listitem', style: { ...commentItem, ...overviewItem, cursor: 'default' } },
                  h(
                    'div',
                    { style: overviewMeta },
                    h('span', { style: { ...stripNum, color: MUTED } }, '#' + item.number),
                    h('span', { style: { fontWeight: 600, color: item.round !== undefined ? '#9a5b00' : 'inherit' } }, entryWord(item)),
                    record && record.partial
                      ? h('span', { style: { color: '#9a5b00', fontWeight: 600 } }, t('overview.partial'))
                      : null,
                    record && record.kind !== 'test' && record.selected
                      ? h('span', null, t('overview.selected', { label: labelOf(labels, record.selected) }))
                      : null,
                    comments.length > 0 ? h('span', null, t('overview.comments', { count: comments.length })) : null,
                  ),
                  h('div', { style: overviewQuestion }, String(item.question || '')),
                  comments.map((comment, index) =>
                    h(
                      'div',
                      { key: String(index), style: overviewCommentBlock },
                      h('div', { style: overviewCommentAnchor }, anchorLabel(comment.anchor)),
                      h('div', { style: overviewCommentText }, comment.text),
                    ),
                  ),
                  record && record.note
                    ? h(
                        'div',
                        { style: overviewCommentBlock },
                        h('div', { style: overviewCommentAnchor }, t('bubble.note')),
                        h('div', { style: overviewCommentText }, record.note),
                      )
                    : null,
                  record && record.kind === 'test' && record.observed
                    ? h(
                        'div',
                        { style: overviewCommentBlock },
                        h('div', { style: overviewCommentAnchor }, t('record.observed')),
                        h('div', { style: overviewCommentText }, record.observed),
                      )
                    : null,
                )
              }),
            ),
        h(
          'div',
          { style: overviewExport },
          h('button', { type: 'button', style: exportButton, onClick: copy }, copied ? t('overview.copied') : t('overview.copy')),
          h('button', { type: 'button', style: exportPrimary, onClick: download }, t('overview.download')),
        ),
      )
    }

    function RoundPanel(props) {
      const info = props.useTabInfo ? props.useTabInfo() : null
      const params = info && info.tab && info.tab.navigation && info.tab.navigation.params
      // The cursor: the round the opener navigated to. Absent means "the latest".
      // It lives in the tab's own navigation, so a reload, an undo and a second
      // open all land on the same round; the panel holds no round id of its own.
      const cursor = params && typeof params.roundId === 'string' && params.roundId !== '' ? params.roundId : undefined
      const [state, setState] = React.useState({ loading: true, error: null, rounds: [] })
      const [view, setView] = React.useState('round')
      // The host's own history of this conversation, folded: the way back when
      // the chat snapshot is empty — a restart, a refresh, a chat window that
      // never loaded this session. It arrives on its own and never blocks the
      // first screen; the open rounds are already on their way from `/rounds`.
      const [historyRecords, setHistoryRecords] = React.useState([])
      // Whether that read has answered once. Its `loading` is what keeps an empty
      // tab from claiming "No round is open" before it knows: the log, the host's
      // history and the stand-ins are three separate answers to one question.
      const [historyState, setHistoryState] = React.useState('loading')
      // Settled copies the host still holds for rounds the log has not landed
      // yet. The log wins a duplicate, so the map empties as the log catches up.
      const standIns = React.useRef(new Map())
      const navigate = typeof props.navigate === 'function' ? props.navigate : () => {}

      // The history source is resolved per render, not captured once: the tab body
      // can mount before the seat has bound this conversation's chat, and a prop
      // computed once would then stay empty for as long as the tab is open.
      const history = typeof props.history === 'function' ? props.history() : props.history
      const logNow = () => recordsFromChat(history && typeof history.getSnapshot === 'function' ? history.getSnapshot() : null)
      // A source that never arrives must not leave the tab empty forever: while it
      // is missing, ask again a few times (the binding lands a tick after the seat
      // adopts the session) and then stop — a tab that keeps a timer forever is
      // worse than one that is honestly empty.
      //
      // Two effects, not one: the retry has to re-arm itself, and an effect whose
      // deps are `[history]` never runs again while `history` stays null — the
      // tick is what makes the second attempt happen at all.
      const [tick, retune] = React.useState(0)
      const retries = React.useRef(0)
      React.useEffect(() => {
        if (!history || typeof history.subscribe !== 'function') return undefined
        retries.current = 0
        return history.subscribe(() => retune((value) => value + 1))
      }, [history])
      React.useEffect(() => {
        if (history !== null && history !== undefined) return undefined
        if (retries.current >= 8) return undefined
        const timer = setTimeout(() => {
          retries.current += 1
          retune((value) => value + 1)
        }, 250)
        return () => clearTimeout(timer)
      }, [history, tick])

      // The one read that survives a restart: the host walks this conversation
      // and its subagent descendants and answers with their clarity events, and
      // `historyFold` turns them into the same records the log produces. It is an
      // effect, never a render: a fetch in the body would fire on every re-render
      // — once per keystroke in the compose box of the round below.
      //
      // The first screen reads at once. After that, a settlement is written to the
      // log a moment after it happens and a burst can carry several at once, so
      // those triggers go through a 250ms trailing debounce and a single read in
      // flight: a trigger during it is remembered once, not once per event. A
      // newer read owns the screen — an answer whose read has been superseded is
      // dropped — and unmount or a session change aborts the request and silences
      // whatever still lands.
      React.useEffect(() => {
        // Not every embedding that loads this bundle has `AbortController`; without
        // one the read simply runs to its end, and `live` keeps the stale answer
        // out of a panel that is gone.
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        const signal = controller === null ? undefined : controller.signal
        let live = true
        let ticket = 0
        let inFlight = false
        let queued = false
        let timer = null
        setHistoryState('loading')
        const load = async () => {
          if (!live) return
          if (inFlight) {
            // The burst is one refresh: remember that it needs a re-read, and let
            // the read in flight start it when it lands.
            queued = true
            return
          }
          inFlight = true
          const mine = ++ticket
          let sessions = []
          try {
            sessions = await historyOf(props.sessionId, signal)
          } catch {
            // A route that is missing, fenced off, or broken costs the history and
            // never the panel: the open rounds and the log are still on screen.
            sessions = []
          }
          inFlight = false
          if (!live) return
          // Only the newest read answers: a ticket overtaken while it waited must
          // not paint the screen, even if it lands last.
          if (mine === ticket) {
            setHistoryRecords(historyFold(sessions))
            setHistoryState('ready')
          }
          if (queued) {
            queued = false
            load()
          }
        }
        const schedule = () => {
          if (timer !== null) clearTimeout(timer)
          timer = setTimeout(() => {
            timer = null
            load()
          }, HISTORY_DEBOUNCE)
        }
        load()
        // `historyFeed`, not `roundFeed`: a round opening writes nothing to the
        // log, and reading the corpus for it would answer only what is already on
        // screen. A settlement and a reconnect do change the answer.
        const unsubscribe = historyFeed.subscribe(schedule)
        return () => {
          live = false
          if (timer !== null) clearTimeout(timer)
          if (controller !== null) controller.abort()
          unsubscribe()
        }
      }, [props.sessionId])

      React.useEffect(() => {
        let live = true
        let ticket = 0
        const load = async () => {
          const mine = ++ticket
          let rounds = []
          let standIn = null
          try {
            const body = await api('/rounds?sessionId=' + encodeURIComponent(props.sessionId))
            rounds = (Array.isArray(body.rounds) ? body.rounds : []).filter(
              (round) => round && belongsTo(round, props.sessionId) && round.status === 'open',
            )
            // The cursor names a round that is neither open nor in the log yet.
            // The host may still hold the copy it settled a moment ago, in this
            // process; ask once. A 404 is the honest "nowhere", and the panel
            // falls back to the latest below.
            const known = rounds.some((round) => round.id === cursor)
            if (!known && cursor !== undefined && !logNow().some((record) => record.roundId === cursor)) {
              try {
                const single = await api('/round?id=' + encodeURIComponent(cursor))
                if (single.round && belongsTo(single.round, props.sessionId) && single.round.status !== 'open') standIn = single.round
              } catch {
                // Nowhere to be had: the fallback below is the answer.
              }
            }
          } catch (cause) {
            if (live && mine === ticket) {
              setState({ loading: false, error: cause instanceof Error ? cause.message : String(cause), rounds: [] })
            }
            return
          }
          if (!live || mine !== ticket) return
          if (standIn !== null) standIns.current.set(standIn.id, standIn)
          // Keep the round on screen while a refresh is in flight; only a first
          // load shows the placeholder.
          setState({ loading: false, error: null, rounds })
        }
        load()
        const unsubscribe = roundFeed.subscribe(load)
        return () => {
          live = false
          unsubscribe()
        }
        // `history` is in the deps so that a binding that landed after the first
        // load re-runs it: `load` closes over `logNow`, and a closure holding the
        // null of the first render would keep re-reading an empty log.
      }, [cursor, props.sessionId, history])

      const records = mergeRecords(logNow(), historyRecords, standIns.current)
      const items = entriesOf(records, state.rounds, props.sessionId)
      const ordered = stripOrder(items)

      if (view === 'overview') {
        return h(Overview, { items: ordered, sessionId: props.sessionId, onBack: () => setView('round') })
      }

      if (state.error) {
        return h('div', scope(rootPadded), h('div', { style: errorText, role: 'alert' }, state.error))
      }
      // Until the host has answered once, "the latest" is not known yet: showing
      // a record first and swapping to a waiting round would be a flash.
      if (cursor === undefined && state.loading) {
        return h('div', scope(rootPadded), h('div', { style: { color: MUTED } }, t('state.reading')))
      }

      // What is on screen, derived on every render from four sources: the host's
      // open rounds, and the three record sources merged above — the log, the
      // host's history and the host's stand-ins.
      const open = pickOpen(state.rounds, props.sessionId, cursor)
      let entry = null
      if (cursor !== undefined) {
        if (open && open.id === cursor) entry = { live: open }
        else {
          const record = records.find((item) => item.roundId === cursor)
          if (record) entry = { record }
        }
      }
      // A cursor that names nothing anywhere — an id from before a restart, a
      // round the chat window has not loaded — falls back to the latest, once
      // the host has answered. Before that nothing is known to be the latest.
      if (entry === null && (!state.loading || cursor === undefined)) {
        if (open) entry = { live: open }
        else if (records.length > 0) entry = { record: records[records.length - 1] }
      }
      const strip = ordered.length === 0
        ? null
        : h(Strip, {
            items: ordered,
            current: entry === null ? undefined : entry.live ? entry.live.id : entry.record.roundId,
            onOpen: navigate,
            onOverview: () => setView('overview'),
          })
      if (entry === null) {
        // The history read is part of "is anything on screen at all": until it has
        // answered once, "No round is open" would be a claim the panel cannot make
        // yet — the record it is looking for may be the one still in flight.
        if (state.loading || historyState === 'loading') {
          return h('div', scope(rootPadded), h('div', { style: { color: MUTED } }, t('state.reading')))
        }
        return h(
          'div',
          scope(rootPadded),
          strip,
          h('div', { style: eyebrow }, 'Collaborative Clarity'),
          h('h2', { style: title }, t('state.noRound')),
          h('p', { style: context }, t('state.noRoundHint')),
        )
      }

      if (entry.record) {
        return h(
          'div',
          // `rootPadded`: a record has no decision bar under it, so it carries its
          // own bottom padding — `root` ends at 0 because the bar carries it.
          { key: entry.record.roundId, className: 'clarity-scope clarity-arrival', style: rootPadded },
          strip,
          h(RecordView, { record: entry.record, inline: true }),
        )
      }

      const round = entry.live
      // The host has settled the round that was on screen; the log lands a
      // moment later. Its copy stands in until then, built from the round that
      // was on screen and the result the route just returned — no second fetch
      // and no second description to drift.
      const complete = (result, settled) => {
        // A cancelled round is not history: the fold draws no row for it, so a
        // stand-in would show it in the strip until the next reload and then
        // renumber every round after it when it vanished (round 0030's rule).
        if (result.status !== 'cancelled') {
          standIns.current.set(settled.id, { ...settled, status: result.verdict, result })
        }
        setState((previous) => ({ ...previous, rounds: previous.rounds.filter((item) => item.id !== settled.id) }))
      }
      return h(
        'div',
        { key: round.id, className: 'clarity-scope clarity-arrival', style: root },
        strip,
        h(Header, { round }),
        round.kind === 'test' ? h(TestView, { round, onSent: complete }) : h(DecisionView, { round, onSent: complete }),
      )
    }

    function TabTitle() {
      return h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', minWidth: 0 } },
        h(ClarityIcon, { size: 13 }),
        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, 'Clarity'),
      )
    }

    const pending = new Map()
    const pendingListeners = new Set()
    let openRound = () => {}
    let publishPendingInteraction = null

    function notifyPending() {
      for (const listener of pendingListeners) listener()
    }

    function rememberPending(round) {
      const release = publishPendingInteraction === null
        ? null
        : publishPendingInteraction(
            // The row the user sees: a subagent's session has none, so its
            // round's warning belongs on the root conversation's row.
            { key: round.id, kind: 'question', sessionId: visibleSessionOf(round) },
            async () => {},
          )
      pending.set(round.id, {
        id: round.id,
        sessionId: round.sessionId,
        session: round.session || null,
        decision: round.decision,
        kind: round.kind,
        createdAt: round.createdAt || Date.now(),
        release,
      })
      notifyPending()
    }

    /**
     * Reconcile the pending map with the host's authoritative open-round list.
     *
     * A dropped stream, a reload, or a missed frame all converge here: the host
     * is the source of truth, so reconnecting re-reads it instead of trusting
     * what the browser accumulated.
     * @param {object[]} rounds - every round still open on the host.
     * @returns {void}
     */
    function replacePending(rounds) {
      const live = new Set()
      for (const round of rounds) {
        if (!round || typeof round.id !== 'string') continue
        live.add(round.id)
        if (!pending.has(round.id)) rememberPending(round)
      }
      for (const roundId of [...pending.keys()]) {
        if (!live.has(roundId)) forgetPending(roundId)
      }
    }

    /** The newest round waiting in one conversation, or null. */
    function latestPendingFor(sessionId) {
      let latest = null
      for (const entry of pending.values()) {
        if (!belongsTo(entry, sessionId)) continue
        if (latest === null || (entry.createdAt || 0) >= (latest.createdAt || 0)) latest = entry
      }
      return latest
    }

    function forgetPending(roundId) {
      const entry = pending.get(roundId)
      if (entry === undefined) return
      pending.delete(roundId)
      try {
        entry.release?.()
      } catch {
        // The domain was already torn down.
      }
      notifyPending()
    }

    function SessionPendingDot(props) {
      const [, force] = React.useReducer((value) => value + 1, 0)
      React.useEffect(() => {
        pendingListeners.add(force)
        return () => {
          pendingListeners.delete(force)
        }
      }, [])
      const waiting = [...pending.values()].filter((round) => belongsTo(round, props.sessionId))
      if (waiting.length === 0) return null
      const latest = waiting[waiting.length - 1]
      return h(
        'span',
        {
          role: 'img',
          title: latest.decision,
          'aria-label': 'A round is waiting for you: ' + latest.decision,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '16px',
            height: '16px',
            flex: 'none',
          },
        },
        h('span', {
          style: {
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: '#f59e0b',
            boxShadow: '0 0 0 3px rgba(245, 158, 11, .18)',
          },
          'aria-hidden': true,
        }),
      )
    }

    // -------------------------------------------------------------------------
    // The decision row in the transcript
    //
    // A round's outcome is already in the session log: the tool call and its
    // result are recorded events. So this row is projected from those events and
    // never read back from the plugin store — a reload, a second browser, and
    // next month's history page all draw the same bubble. `ask_user_question`
    // records its answered batches the same way; this is that seam, for our tool.
    // -------------------------------------------------------------------------

    const CHAT_SLOT = 'conversation.chat.node'
    const NODE_KIND = 'clarity-decision'
    const ROUND_TOOL = 'clarity_round'
    const TEST_TOOL = 'clarity_test'

    /**
     * The bubble every real user message is drawn with, when this harness has it.
     *
     * It is a baseline client module of the host, not one of ours, so the row
     * lands indistinguishable from the chat around it. A harness without it gets
     * our own box: a missing primitive must cost the styling, not the row.
     */
    const SharedBubble = (() => {
      try {
        const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
        const candidate = primitives === null || primitives === undefined ? null : primitives.UserMessageBubble
        return candidate === undefined ? null : candidate
      } catch {
        return null
      }
    })()

    /** Parse a tool payload that arrives either as JSON text or as a ready value. */
    function readJson(value) {
      if (typeof value === 'string') {
        try {
          const parsed = JSON.parse(value)
          return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
        } catch {
          return null
        }
      }
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
    }

    /** The one text block a tool result carries, or '' when it carries anything else. */
    function resultText(message) {
      const content = message && Array.isArray(message.content) ? message.content : []
      if (content.length !== 1 || !content[0] || content[0].type !== 'text') return ''
      return typeof content[0].text === 'string' ? content[0].text : ''
    }

    /** The label a variant id had in this round's arguments. */
    function labelOf(labels, id) {
      if (typeof id !== 'string' || id === '') return ''
      return labels[id] === undefined ? id : labels[id]
    }

    /** The recorded verdict as a word, or '' for a verdict this row does not draw. */
    function verdictWord(verdict) {
      if (verdict === 'accept') return t('bubble.accept')
      if (verdict === 'revise') return t('bubble.revise')
      if (verdict === 'reject') return t('bubble.reject')
      if (verdict === 'pass') return t('bubble.pass')
      if (verdict === 'fail') return t('bubble.fail')
      if (verdict === 'blocked') return t('bubble.blocked')
      return ''
    }

    /** One line for those decisions that picked a variant. */
    function verdictLine(data) {
      const word = verdictWord(data && data.verdict)
      if (word === '') return ''
      if (!data.variantLabel) return word
      return word + ' · ' + t('bubble.variant', { label: data.variantLabel })
    }

    /** The file name of a path the Host wrote, for the one-line screenshot row. */
    function fileNameOf(path) {
      const parts = String(path).split('/')
      const last = parts[parts.length - 1]
      return last === '' ? String(path) : last
    }

    /** What the copy action writes: the same lines, without the chrome. */
    function bubbleText(data) {
      const lines = []
      if (data.candidate || data.decision) lines.push(data.candidate || data.decision)
      const line = verdictLine(data)
      if (line !== '') lines.push(line)
      // The copy is what leaves the app; it must not read as a complete record.
      if (data.partial) lines.push(t('bubble.partial'))
      if (data.observed) lines.push(data.observed)
      for (const comment of Array.isArray(data.comments) ? data.comments : []) {
        lines.push(anchorLabel(comment.anchor) + ' — ' + comment.text)
      }
      if (data.note) lines.push(t('bubble.noteLine', { note: data.note }))
      const shots = Array.isArray(data.shots) ? data.shots : []
      for (const path of shots) lines.push(t('bubble.shots') + ' ' + path)
      return lines.join('\n')
    }

    /** The verbs each kind of row can word; anything else draws nothing. */
    const DECISION_VERDICTS = ['accept', 'revise', 'reject']
    const TEST_VERDICTS = ['pass', 'fail', 'blocked']

    /** The screenshot paths the Host wrote, in gate order, relative to the session. */
    function shotPaths(value) {
      const paths = []
      for (const shot of Array.isArray(value) ? value : []) {
        if (!shot || typeof shot.path !== 'string' || shot.path === '') continue
        paths.push(shot.path)
      }
      return paths
    }

    /**
     * The advice a round gave, kept as the call gave it.
     *
     * The record a user reads back days later is mostly this: what was asked, each
     * variant's own why, and what it cost. A round stored before the schema split
     * carried one `recommendation` sentence; it reads back as that variant's why
     * and as the recommendation, so an old log renders without being rewritten.
     * The artifact itself is not in the log — its path is, and the file is the
     * record (round 0002's rule).
     */
    function adviceOf(variants) {
      const list = []
      for (const variant of Array.isArray(variants) ? variants : []) {
        if (!variant || typeof variant.id !== 'string' || variant.id === '') continue
        const path = typeof variant.path === 'string' ? variant.path : typeof variant.source === 'string' ? variant.source : ''
        list.push({
          id: variant.id,
          label:
            typeof variant.label === 'string' && variant.label !== ''
              ? variant.label
              : path === ''
                ? variant.id
                : baseName(path),
          path,
          note: typeof variant.note === 'string' ? variant.note : '',
          why: whyOf(variant),
          recommended: isRecommended(variant),
          cost: Array.isArray(variant.cost) ? variant.cost.filter((item) => typeof item === 'string') : [],
          real: Array.isArray(variant.real) ? variant.real.filter((item) => typeof item === 'string') : [],
          mocked: Array.isArray(variant.mocked) ? variant.mocked.filter((item) => typeof item === 'string') : [],
          omitted: Array.isArray(variant.omitted) ? variant.omitted.filter((item) => typeof item === 'string') : [],
        })
      }
      return list
    }

    /** The comments a decision carried, each with the variant it belongs to. */
    function commentsOf(value) {
      const comments = []
      for (const comment of Array.isArray(value) ? value : []) {
        if (!comment || typeof comment.text !== 'string' || comment.text === '') continue
        const clean = {
          text: comment.text,
          // A stored anchor is what the panel sent; anything else is read as the
          // whole-variant anchor, which is the widest true statement.
          anchor: isAnchor(comment.anchor) ? comment.anchor : { kind: 'variant' },
        }
        if (typeof comment.variantId === 'string' && comment.variantId !== '') clean.variantId = comment.variantId
        comments.push(clean)
      }
      return comments
    }

    /**
     * Fold our own tool call into the row that records what the user chose.
     *
     * `start` keeps the decision sentence, the context and the advice from the
     * call arguments; `update` reads the verdict out of the tool result. Everything
     * else — a cancelled round, a round still pending, an error, a result that
     * is not ours — leaves the node unset, and an unset node is a row that is
     * simply not there. The node is built once, in `update`, so replaying the
     * same history hands the view back the same object instead of a new one.
     *
     * The folded `data` is also the tab's record (round 0030): the transcript
     * bubble and the tab's history read the same projection, so the two cannot
     * disagree about what was decided.
     */
    const decisionNode = {
      kind: 'clarity-round',
      target: 'chat',
      match(event) {
        if (event === null || typeof event !== 'object') return null
        if (event.type === 'tool/call') {
          const data = event.data
          if (!data || (data.name !== ROUND_TOOL && data.name !== TEST_TOOL)) return null
          return { id: String(data.callId), role: 'start' }
        }
        if (event.type === 'tool/result' && event.surfaceOp === 'append') {
          // A native result does not name its tool. The call id is the identity,
          // and the round id inside the payload says the result is one of ours:
          // every other tool's result is left to the generic Tool row.
          const message = event.data ? event.data.message : null
          const callId = message && message.source ? message.source.callId : undefined
          if (typeof callId !== 'string') return null
          const value = readJson(resultText(message))
          if (!value || typeof value.roundId !== 'string') return null
          return { id: callId, role: 'update' }
        }
        return null
      },
      start(_context, match) {
        const event = match.event
        const args = event && event.type === 'tool/call' ? readJson(event.data.arguments) : null
        const test = event && event.type === 'tool/call' && event.data.name === TEST_TOOL
        const variants = args && Array.isArray(args.variants) ? args.variants : []
        const labels = {}
        for (const variant of adviceOf(variants)) labels[variant.id] = variant.label
        // The muted first line: the question that was asked, or what was tested.
        const label = test
          ? args && typeof args.candidate === 'string' ? args.candidate : ''
          : args && typeof args.decision === 'string' ? args.decision : ''
        return {
          kind: test ? 'test' : 'decision',
          label,
          labels,
          context: !test && args && typeof args.context === 'string' ? args.context : '',
          advice: test ? [] : adviceOf(variants),
          node: null,
        }
      },
      update(context, match) {
        const state = context.state
        // Settled once, and the first settlement stands: a later event for the
        // same call must not rewrite a row the user may already be reading.
        if (!state || state.node !== null) return state
        const event = match.event
        const message = event && event.type === 'tool/result' ? event.data.message : null
        if (!message || message.isError === true) return state
        const value = readJson(resultText(message))
        // One check per kind, and it is the whole rule: a verb this row can
        // word. Everything the Host says otherwise — pending, cancelled,
        // errored, a verb from the other kind — leaves the node unset, and an
        // unset node is a row that is simply not there.
        const drawable = state.kind === 'test' ? TEST_VERDICTS : DECISION_VERDICTS
        if (!value || !drawable.includes(value.verdict)) return state
        const data = {
          kind: state.kind,
          roundId: value.roundId,
          verdict: value.verdict,
          selected: typeof value.selected === 'string' ? value.selected : '',
          // The host marks a final it could only rebuild from the job's detail.
          // Keep the marker so the row and the record can say what is missing;
          // never let the missing fields read as an empty answer.
          partial: value.partial === true,
          time: typeof event.time === 'number' ? event.time : 0,
          // When the round opened, not when it was answered: `#N` is assigned by
          // the first, so settling never renumbers the strip (round 0035's rule).
          openedAt:
            context.start && context.start.event && typeof context.start.event.time === 'number'
              ? context.start.event.time
              : event.time,
        }
        if (state.kind === 'test') {
          data.candidate = state.label
          data.observed = typeof value.observed === 'string' ? value.observed : ''
          data.shots = shotPaths(value.screenshots)
        } else {
          data.decision = state.label
          data.context = state.context
          data.variants = state.advice
          data.variantLabel = value.verdict === 'reject' ? '' : labelOf(state.labels, value.selected)
          data.comments = commentsOf(value.comments)
          data.note = typeof value.note === 'string' ? value.note : ''
        }
        return {
          ...state,
          node: {
            key: context.key,
            id: context.id,
            kind: NODE_KIND,
            target: 'chat',
            anchorSeq: event.seq,
            location: context.start ? context.start.location : { kind: 'unresolved' },
            // `turn` is where an answered question batch sits: outside whole-Turn
            // folding, so the record survives the process group collapsing.
            groupTree: 'turn',
            visibility: 'visible',
            data,
          },
        }
      },
      buildViewNode(context) {
        return context.state && context.state.node ? context.state.node : null
      },
    }

    /**
     * The row itself: the decision sentence, then what was decided, then the
     * reasons the user gave for it.
     *
     * Reading is the only thing this row does. It answers no request and starts
     * nothing; the copy action only touches the clipboard.
     */
    function DecisionBubble(props) {
      const data = (props && props.node && props.node.data) || {}
      const openFile = props && typeof props.openFile === 'function' ? props.openFile : null
      const [copied, setCopied] = React.useState(false)
      const copy = () => {
        if (typeof navigator === 'undefined' || !navigator.clipboard) return
        Promise.resolve(navigator.clipboard.writeText(bubbleText(data)))
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {
            // A refused clipboard is not worth a banner over a transcript row.
          })
      }
      const body = []
      const lead = data.candidate || data.decision
      if (lead) body.push(h('div', { key: 'question', style: bubbleQuestion }, lead))
      body.push(h('div', { key: 'verdict', style: bubbleVerdict }, verdictLine(data)))
      if (data.partial) body.push(h('div', { key: 'partial', style: bubblePartial }, t('bubble.partial')))
      if (data.observed) body.push(h('div', { key: 'observed', style: bubbleObserved }, data.observed))
      const comments = Array.isArray(data.comments) ? data.comments : []
      if (comments.length > 0) {
        body.push(
          h(
            'ul',
            { key: 'comments', style: bubbleComments },
            comments.map((comment, index) =>
              h(
                'li',
                { key: String(index), style: bubbleComment },
                h('span', { style: bubbleAnchor }, anchorLabel(comment.anchor)),
                h('span', { style: bubbleBody }, comment.text),
              ),
            ),
          ),
        )
      }
      if (data.note) {
        body.push(
          h(
            'div',
            { key: 'note', style: bubbleNote },
            h('span', { style: bubbleAnchor }, t('bubble.note')),
            h('span', { style: bubbleBody }, data.note),
          ),
        )
      }
      const shots = Array.isArray(data.shots) ? data.shots : []
      if (shots.length > 0) {
        // One line of file names, each one a link into the right Sidebar: the
        // path is the whole point of the link, so it rides in the title rather
        // than taking three lines of bubble. The preview side already knows how
        // to draw an image from a session-relative path.
        body.push(
          h(
            'div',
            { key: 'shots', style: bubbleShots },
            h('span', { style: bubbleShotsLabel }, t('bubble.shots')),
            shots.map((path, index) =>
              h(
                'button',
                {
                  key: String(index),
                  type: 'button',
                  style: bubbleShotLink,
                  title: path,
                  'aria-label': t('bubble.openShot', { name: fileNameOf(path) }),
                  onClick: () => {
                    if (openFile !== null) openFile(path)
                  },
                },
                fileNameOf(path),
              ),
            ),
          ),
        )
      }
      return h(
        'div',
        {
          style: bubbleRow,
          role: 'group',
          'aria-label': data.kind === 'test' ? t('header.realTest') : t('bubble.label'),
          'data-clarity-decision': '',
        },
        h(
          'div',
          { style: bubbleWidth },
          SharedBubble === null ? h('div', { style: bubbleBox }, body) : h(SharedBubble, { style: bubbleBox }, body),
        ),
        h(
          'div',
          { style: bubbleActions },
          h('span', null, clock(data.time)),
          h('button', { type: 'button', style: bubbleAction, onClick: copy }, copied ? t('bubble.copied') : t('bubble.copy')),
        ),
      )
    }

    const bubbleRow = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-end',
      gap: '4px',
      width: '100%',
      fontFamily: FONT,
    }
    const bubbleWidth = { maxWidth: 'min(84%, 560px)', minWidth: 0 }
    const bubbleBox = {
      background: 'var(--dsw-alias-bg-layer-2)',
      border: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06))',
      borderRadius: 'var(--dsw-radius-lg, 12px)',
      padding: '8px 12px',
      fontSize: '13px',
      lineHeight: '20px',
      textAlign: 'left',
    }
    const bubbleQuestion = { color: MUTED, fontSize: '12px', lineHeight: '18px' }
    const bubbleVerdict = { marginTop: '3px' }
    const bubblePartial = { marginTop: '1px', color: MUTED, fontSize: '11px', lineHeight: '16px' }
    const bubbleComments = {
      listStyle: 'none',
      margin: '6px 0 0',
      padding: '4px 0 0',
      borderTop: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.07))',
    }
    const bubbleComment = { display: 'flex', flexDirection: 'column', paddingTop: '4px', fontSize: '12.5px' }
    const bubbleAnchor = { color: MUTED, fontSize: '11px', lineHeight: '16px' }
    const bubbleBody = { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }
    const bubbleObserved = {
      margin: '6px 0 0',
      paddingTop: '4px',
      borderTop: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.07))',
      fontSize: '12.5px',
      overflowWrap: 'anywhere',
      whiteSpace: 'pre-wrap',
    }
    const bubbleShots = {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      gap: '0 6px',
      marginTop: '6px',
      paddingTop: '4px',
      borderTop: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.07))',
      fontSize: '11px',
      lineHeight: '16px',
    }
    const bubbleShotsLabel = { color: MUTED }
    const bubbleShotLink = {
      border: 'none',
      background: 'transparent',
      padding: 0,
      margin: 0,
      font: 'inherit',
      fontFamily: MONO,
      color: 'var(--dsw-alias-brand-primary, var(--dsw-alias-label-primary))',
      textDecoration: 'underline',
      textUnderlineOffset: '2px',
      cursor: 'pointer',
    }
    const bubbleNote = {
      display: 'flex',
      flexDirection: 'column',
      marginTop: '6px',
      paddingTop: '4px',
      borderTop: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.07))',
      fontSize: '12.5px',
    }
    const bubbleActions = {
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      paddingRight: '2px',
      color: MUTED,
      fontSize: '11px',
      lineHeight: '16px',
    }
    const bubbleAction = {
      border: 'none',
      background: 'transparent',
      color: 'inherit',
      font: 'inherit',
      cursor: 'pointer',
      padding: '0 2px',
    }

    const pluginApi = {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight', 'uiSession'],
      apply(ctx) {
        // The motion stylesheet is the only global this plugin adds to the page, and
        // it goes in once, under its own id.
        ctx.effect(() => ensureStyle(), 'clarity motion styles')
        // The panel speaks the GUI's language when the locale service is there: the
        // user picks it in Settings → General, and the choice reaches this tab
        // without a reload. `ctx.inject` waits for the service rather than sampling
        // it once, so load order does not decide the language; a composition without
        // the service never runs this callback and keeps the English table.
        if (typeof ctx.inject === 'function') {
          ctx.inject(['locale'], (arena) => {
            const locale = arena.locale
            if (!locale || typeof locale.register !== 'function' || typeof locale.bind !== 'function') return
            const bound = locale.bind(NS)
            arena.effect(
              () => locale.register(NS, { en: MESSAGES.en, zh: MESSAGES.zh }),
              'collaborative-clarity: dictionaries',
            )
            const previous = t
            t = (key, vars) => fillMessage(bound(key), vars)
            return () => {
              t = previous
            }
          })
        }
        publishPendingInteraction = ctx.uiSession.registerPendingInteraction(() => 5)
        openRound = (roundId) => {
          try {
            ctx.sidebarRight.openTab(KIND, { params: { roundId } })
            return true
          } catch (cause) {
            console.warn('[clarity] could not open the round tab:', cause)
            return false
          }
        }
        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register({
              id: TAB_ID,
              kind: KIND,
              title: () => 'Clarity',
              // One Clarity tab per conversation: a new round navigates the tab
              // that is already there instead of pinning a second, stale copy
              // to the round it was opened with.
              multiple: false,
              guide: [
                {
                  id: 'clarity',
                  order: 40,
                  title: () => 'Clarity',
                  description: () => t('tab.guide'),
                  icon: ClarityIcon,
                },
              ],
            }),
          'clarity tab type',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.right.pane.tab', () =>
              ctx.slots.register(
                {
                  name: 'sidebar.right.pane.tab',
                  key: TAB_ID,
                  // The body reads its history through a resolver, not a snapshot:
                  // the chat binding can land after the body mounts, so the panel
                  // asks on every render instead of being handed a value once.
                  inject: (sessionId) => ({ sessionId, history: () => historySourceFor(sessionId), navigate: (roundId) => openRound(roundId) }),
                },
                RoundPanel,
              ),
            ),
          'clarity tab body',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.right.pane.tab.title', () =>
              ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, TabTitle),
            ),
          'clarity tab chip',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.session.row.leading', () =>
              ctx.slots.register({ name: 'sidebar.session.row.leading', id: 'clarity-pending' }, SessionPendingDot),
            ),
          'clarity session dot',
        )

        // The transcript row, and the tab's history. `uiConversation` is
        // optional, like the locale service: a composition without the chat
        // keeps the tab and loses the bubble and the records. The definition
        // reads the events; the renderer below is reached only where the slot
        // exists; the tab reads the fold back through the session's binding.
        if (typeof ctx.inject === 'function') {
          ctx.inject(['uiConversation'], (arena) => {
            const uiConversation = arena.uiConversation
            if (!uiConversation || !uiConversation.events || typeof uiConversation.events.register !== 'function') {
              return undefined
            }
            const disposeRow = arena.effect(() => uiConversation.events.register(decisionNode), 'clarity chat row')
            if (typeof uiConversation.binding === 'function') conversation = uiConversation
            return () => {
              conversation = null
              historySources.clear()
              disposeRow()
            }
          })
        }
        ctx.effect(
          () =>
            ctx.slots.inject(CHAT_SLOT, () =>
              ctx.slots.register({ name: CHAT_SLOT, key: NODE_KIND }, DecisionBubble),
            ),
          'clarity chat bubble',
        )

        // A round that opened while another conversation was on screen never
        // got its tab opened. Surface it when its conversation comes back.
        let autoOpened = ''
        const openWaitingRound = () => {
          const sessionId = ctx.sidebarRight.mounted.getSnapshot()
          if (typeof sessionId !== 'string' || sessionId === '') return
          const waiting = latestPendingFor(sessionId)
          if (waiting === null) {
            autoOpened = ''
            return
          }
          const key = sessionId + '/' + waiting.id
          if (autoOpened === key) return
          autoOpened = key
          // The seat adopts the session's store a tick after the selection
          // changes; retry briefly rather than dropping the round.
          let tries = 0
          const attempt = () => {
            if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return
            if (openRound(waiting.id)) return
            tries += 1
            if (tries < 8) setTimeout(attempt, 75)
          }
          attempt()
        }
        ctx.effect(() => {
          const unsubscribe = ctx.sidebarRight.mounted.subscribe(openWaitingRound)
          openWaitingRound()
          return unsubscribe
        }, 'clarity on-screen session')

        ctx.effect(() => {
          const source = new EventSource(API + '/events')
          const refresh = async () => {
            try {
              const body = await api('/rounds')
              replacePending(Array.isArray(body.rounds) ? body.rounds : [])
            } catch {
              // The dot is an aid; a failed refresh must not break the stream.
            }
            roundFeed.publish()
            // A reconnect may have missed a settlement: the log is re-read once
            // the tab is back, debounced like any other history trigger.
            historyFeed.publish()
            openWaitingRound()
          }
          source.addEventListener('open', () => {
            refresh()
          })
          source.addEventListener('round', (event) => {
            let round
            try {
              round = JSON.parse(event.data)
            } catch {
              return
            }
            if (!round) return
            rememberPending(round)
            roundFeed.publish()
            if (!belongsTo(round, ctx.sidebarRight.mounted.getSnapshot())) return
            openRound(round.id)
          })
          const forget = (event) => {
            try {
              const data = JSON.parse(event.data)
              if (data && typeof data.roundId === 'string') forgetPending(data.roundId)
            } catch {
              // The feed refresh below still reconciles the whole set.
            }
            roundFeed.publish()
            // The settlement is what the log is about to carry, and the tab's
            // history is a fold of that log: this is the one trigger worth a read.
            historyFeed.publish()
          }
          source.addEventListener('decided', forget)
          source.addEventListener('tested', forget)
          return () => source.close()
        }, 'clarity events')
      },
    }
    Object.defineProperty(pluginApi, '__test', {
      value: {
        clarityBridge,
        withBridge,
        anchorLabel,
        contentHash,
        isAnchor,
        MESSAGES,
        STYLE_RULES,
        Header,
        DecisionView,
        TestView,
        RecordView,
        RoundPanel,
        Strip,
        Overview,
        verdictTone,
        entriesOf,
        stripOrder,
        cellLabel,
        markdownOf,
        reportHtmlOf,
        recordsFromChat,
        recordFromHost,
        mergeRecords,
        historyOf,
        historyFold,
        HISTORY_ROUTE,
        belongsTo,
        pickOpen,
        historySourceFor,
        decisionNode,
        DecisionBubble,
        bubbleText,
      },
      enumerable: false,
    })
    return pluginApi
  },
})
