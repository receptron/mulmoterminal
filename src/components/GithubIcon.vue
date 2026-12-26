<script setup lang="ts">
import { computed } from "vue";
import { GITHUB_ICON_PATHS, type GithubIconName } from "../../common/githubIcons";
import { SVG_LOGO_FRAME } from "./svgLogoFrame";

const props = defineProps<{ name: GithubIconName }>();
const paths = computed(() => GITHUB_ICON_PATHS[props.name]);
</script>

<template>
  <svg v-bind="SVG_LOGO_FRAME" viewBox="0 0 16 16" :data-github-icon="name">
    <path v-for="d in paths" :key="d" :d="d" />
  </svg>
</template>
