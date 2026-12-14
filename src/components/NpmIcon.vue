<script setup lang="ts">
// The npm logo (Simple Icons, CC0), for an npm destination only — as GithubIcon is for GitHub's.
const NPM_LOGO_PATH =
  "M1.763 0C.786 0 0 .786 0 1.763v20.474C0 23.214.786 24 1.763 24h20.474c.977 0 1.763-.786 1.763-1.763V1.763C24 .786 23.214 0 22.237 0zM5.13 5.323l13.837.019-.009 13.836h-3.464l.01-10.382h-3.456L12.04 19.17H5.113z";
</script>

<template>
  <!-- 1em, so the caller sizes it with the same text-[..] it would give a Material Symbol. -->
  <svg class="inline-block size-[1em] flex-none" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" data-npm-icon>
    <path :d="NPM_LOGO_PATH" />
  </svg>
</template>
