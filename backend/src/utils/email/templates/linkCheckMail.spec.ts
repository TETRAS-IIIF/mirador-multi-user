import { linkCheckMail } from './linkCheckMail';

describe('linkCheckMail', () => {
  const base = {
    name: 'Ada <b>',
    appUrl: 'https://mmu.example.org',
    recovered: [],
  };

  it('lists broken items with their reason, escaped', () => {
    const mail = linkCheckMail({
      ...base,
      language: 'en',
      broken: [
        {
          kind: 'manifest',
          title: 'Codex <script>',
          url: 'https://remote.example.org/m.json',
          problem: 'http_error',
          httpStatus: 404,
        },
        {
          kind: 'media',
          title: 'Map',
          url: 'https://remote.example.org/a.jpg',
          problem: 'cors_blocked',
          httpStatus: 200,
        },
      ],
    });
    expect(mail.subject).toBe('Broken links in your manifests or media');
    expect(mail.html).toContain('Codex &lt;script&gt;');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('Ada &lt;b&gt;');
    expect(mail.text).toContain('the server no longer serves it (HTTP 404)');
    expect(mail.text).toContain('(CORS)');
    expect(mail.text).toContain("ask the server's owner");
  });

  it('French, recovered only', () => {
    const mail = linkCheckMail({
      ...base,
      language: 'fr',
      broken: [],
      recovered: [
        {
          kind: 'media',
          title: 'Carte',
          url: 'https://remote.example.org/a.jpg',
          problem: null,
          httpStatus: null,
        },
      ],
    });
    expect(mail.subject).toBe('Vos liens fonctionnent à nouveau');
    expect(mail.text).toContain('Média "Carte"');
    expect(mail.text).not.toContain('CORS');
  });
});
