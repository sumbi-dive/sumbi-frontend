import { defineConfig } from 'vite';

export default defineConfig({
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
