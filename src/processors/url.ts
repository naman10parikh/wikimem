export interface ProcessedUrl {
  title: string;
  content: string;
  url: string;
}

export async function processUrl(url: string): Promise<ProcessedUrl> {
  // Try Firecrawl first if API key is available
  const firecrawlKey = process.env['FIRECRAWL_API_KEY'];
  if (firecrawlKey) {
    return await processWithFirecrawl(url, firecrawlKey);
  }

  // Fallback: basic fetch + HTML strip
  return await processWithFetch(url);
}

async function processWithFirecrawl(url: string, apiKey: string): Promise<ProcessedUrl> {
  const response = await fetch('https://api.firecrawl.dev/v1/scrape', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      url,
      formats: ['markdown'],
    }),
  });

  if (!response.ok) {
    throw new Error(`Firecrawl API error: ${response.status}`);
  }

  const data = (await response.json()) as {
    success?: boolean;
    data?: { markdown?: string; metadata?: { title?: string } };
  };

  if (!data.data?.markdown) {
    throw new Error(`Firecrawl returned no content for ${url}`);
  }

  return {
    title: data.data.metadata?.title ?? new URL(url).hostname,
    content: data.data.markdown,
    url,
  };
}

async function processWithFetch(url: string): Promise<ProcessedUrl> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  // A binary file read as text is garbage: say so instead of ingesting it
  const mimeType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (/^(?:image\/(?!svg)|audio\/|video\/|font\/|application\/(?:pdf|zip|gzip|octet-stream|msword|vnd\.(?:openxmlformats|ms-)))/.test(mimeType)) {
    throw new Error(`${url} is a file (${mimeType}), not a web page. Download it and ingest the file.`);
  }

  const html = await response.text();

  // Extract title
  const titleMatch = html.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i);
  const title = decodeEntities(titleMatch?.[1] ?? '').replace(/\s+/g, ' ').trim() || new URL(url).hostname;

  // Strip HTML to get text content
  // Plain text and Markdown have no tags to strip, unless a page was served with the wrong type
  const isPlainText = /^text\/(?:plain|markdown|x-markdown)\b/i.test(response.headers.get('content-type') ?? '')
    && !/^\s*<(?:!doctype|html|head|title|body)\b/i.test(html);
  const content = isPlainText ? html.trim() : stripHtml(html);

  return {
    title,
    content: `# ${title}\n\nSource: ${url}\n\n${content.substring(0, 15000)}`,
    url,
  };
}

/** Decode numeric and common named entities. &amp; goes last, so "&amp;lt;" stays the text "&lt;". */
function decodeEntities(text: string): string {
  return text
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (match: string, hex?: string, dec?: string) => {
      const code = hex ? parseInt(hex, 16) : parseInt(dec ?? '', 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

function stripHtml(html: string): string {
  // Remove script and style elements
  let text = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
  // Remove HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Decode common entities
  text = decodeEntities(text);
  // Normalize whitespace
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}
