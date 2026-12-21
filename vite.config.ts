import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** public 안 파일들 (받아 둘 것만) */
function publicFiles(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return publicFiles(p, root);
    const rel = '/' + relative(root, p).split('\\').join('/');
    // 배포 설정, 링크 미리보기 이미지, 설명 글, 아이콘 원본 그림은 앱에 필요 없어요
    if (/^\/(_headers|og\.jpg|icon-maskable\.svg)$|\.md$/.test(rel)) return [];
    return [rel];
  });
}

/**
 * 빌드할 때 서비스 워커(sw/sw.js)에 버전과 받아 둘 파일 목록을 채워 dist/sw.js로 내보내요.
 * 버전은 파일 이름(내용 지문 포함)과 public 파일 내용으로 정해서, 무언가 바뀌면 새 버전이 돼요
 */
function serviceWorker(): Plugin {
  return {
    name: 'sumbi-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const pub = publicFiles('public');
      const files = ['/', ...Object.keys(bundle).map((f) => '/' + f), ...pub];
      const hash = createHash('sha256');
      const template = readFileSync('sw/sw.js', 'utf8');
      hash.update(template);
      for (const f of files) hash.update(f);
      for (const f of pub) hash.update(readFileSync(join('public', f)));
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk') hash.update(chunk.code);
      const version = hash.digest('hex').slice(0, 10);
      const source = template
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(files.filter((f) => f !== '/index.html'), null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [serviceWorker()],
  build: {
    rolldownOptions: {
      output: {
        // three.js는 거의 안 바뀌어서 따로 떼어 둬요. 게임 코드만 고쳐 배포하면 three.js는 다시 받지 않아요
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }],
        },
      },
    },
    // three.js 묶음은 원래 커요 (압축하면 약 170KB)
    chunkSizeWarningLimit: 800,
  },
});
