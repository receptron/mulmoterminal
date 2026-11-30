// The module an installed plugin's `import … from "gui-chat-protocol/vue"` resolves to. It must be the
// host's copy: PLUGIN_RUNTIME_KEY is a Symbol created when the module loads, so a second copy would
// inject under a different key and the plugin's useRuntime() would find no runtime.
export * from "gui-chat-protocol/vue";
