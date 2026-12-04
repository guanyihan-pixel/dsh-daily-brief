/**
 * dsh-daily-brief
 *
 * 把一个每天自动更新的「每日要闻」页面接进 DSH：
 * 一条工具调用就能拿到当天国内 / 国际要闻的标题、来源、分类与摘要。
 *
 * 数据来自发布站点上的 digest.json，插件本身不抓取、不调用模型，
 * 因此安装后零配置、零额外费用。
 */

export const name = 'dsh-daily-brief';

export const inject = ['tools'];

/** 默认站点：作者自己发布的那一份，可被 config.baseUrl 覆盖。 */
const DEFAULT_BASE_URL = 'https://guanyihan-pixel.github.io/daily-news';

/** 缓存时长：站点每小时可能更新，5 分钟内不重复请求。 */
const CACHE_MS = 5 * 60 * 1000;

const SECTION_TITLES = {
  domestic: '国内',
  world: '国外',
};

function trim(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatDateLabel(date) {
  if (!date || typeof date !== 'string') return '';
  return date;
}

export function apply(ctx, config = {}) {
  const baseUrl = String(config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  let cache = { at: 0, value: null };

  async function loadDigest() {
    const now = Date.now();
    if (cache.value && now - cache.at < CACHE_MS) return cache.value;

    const url = `${baseUrl}/digest.json`;
    const response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'dsh-daily-brief' },
    });
    if (!response.ok) {
      throw new Error(`获取每日要闻失败（HTTP ${response.status}）：${url}`);
    }
    const digest = await response.json();
    cache = { at: now, value: digest };
    return digest;
  }

  function pickSections(digest, section) {
    const all = digest?.sections ?? {};
    const wanted = section === 'domestic' || section === 'world'
      ? [section]
      : ['domestic', 'world'];
    return wanted
      .filter((id) => Array.isArray(all[id]) && all[id].length > 0)
      .map((id) => ({ id, title: SECTION_TITLES[id] ?? id, items: all[id] }));
  }

  function renderText(digest, sections, limit, withSummary) {
    const head = `每日要闻 · ${formatDateLabel(digest?.date)}${
      digest?.llm?.used ? '' : '（规则版，未经过模型筛选）'
    }`;
    const lines = [head, ''];
    for (const section of sections) {
      lines.push(`【${section.title}】${section.items.length} 条`);
      section.items.slice(0, limit).forEach((item, index) => {
        const meta = [item.category, item.source].filter(Boolean).join(' · ');
        lines.push(`${index + 1}. ${trim(item.title, 120)}${meta ? `（${meta}）` : ''}`);
        if (withSummary && item.summary) lines.push(`   ${trim(item.summary, 220)}`);
      });
      lines.push('');
    }
    const rest = digest?.sectionTotal ?? '';
    if (rest) lines.push(rest);
    lines.push(`原文：${baseUrl}/`);
    return lines.join('\n').trimEnd();
  }

  const output = {
    render: (_args, value) => [
      {
        type: 'text',
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
  };

  if (!ctx.tools?.register) return;

  ctx.tools.register({
    name: 'daily_brief',
    description:
      '读取今天的「每日要闻」：国内 + 国际重要新闻，带分类与中文摘要。数据由 GitHub 每天自动更新，无需联网到本机。',
    output,
    parameters: {
      section: {
        type: 'string',
        description: '要看的版块：all（默认，国内+国外）、domestic（国内）、world（国外）',
        required: false,
      },
      limit: {
        type: 'number',
        description: '每个版块最多显示几条，默认 6',
        required: false,
      },
      withSummary: {
        type: 'boolean',
        description: '是否附带中文摘要，默认 false（只列标题更省 token）',
        required: false,
      },
    },
    execute: async (args = {}) => {
      const section = typeof args.section === 'string' ? args.section : 'all';
      const limit = Number.isFinite(Number(args.limit)) && Number(args.limit) > 0
        ? Math.min(Number(args.limit), 20)
        : 6;
      const withSummary = Boolean(args.withSummary);

      let digest;
      try {
        digest = await loadDigest();
      } catch (error) {
        return { ok: false, error: String(error?.message ?? error), url: `${baseUrl}/` };
      }

      const sections = pickSections(digest, section);
      if (sections.length === 0) {
        return { ok: false, error: '今天还没有生成要闻，稍后再试。', url: `${baseUrl}/` };
      }

      const counts = Object.fromEntries(
        Object.entries(digest.sections ?? {}).map(([id, items]) => [
          id,
          Array.isArray(items) ? items.length : 0,
        ]),
      );

      return {
        ok: true,
        date: digest.date,
        url: `${baseUrl}/`,
        counts,
        text: renderText(digest, sections, limit, withSummary),
      };
    },
  });
}
