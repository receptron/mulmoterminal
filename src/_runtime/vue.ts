// The module an installed plugin's bare `import … from "vue"` resolves to, through the importmap in
// index.html: the host's own Vue, so the plugin's components share its reactivity and app instance.
// `export *` because a plugin is compiled against Vue's whole, moving surface.
export * from "vue";
