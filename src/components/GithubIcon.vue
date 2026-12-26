<script setup lang="ts">
import { computed } from "vue";
import { GITHUB_ICON_PATHS, type GithubIconName } from "../../common/githubIcons";
import SvgLogo from "./SvgLogo.vue";

const props = defineProps<{ name: GithubIconName }>();
const paths = computed(() => GITHUB_ICON_PATHS[props.name]);
</script>

<template>
  <SvgLogo viewBox="0 0 16 16" :data-github-icon="name">
    <path v-for="d in paths" :key="d" :d="d" />
  </SvgLogo>
</template>
