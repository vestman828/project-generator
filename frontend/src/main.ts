import { createApp } from "vue";
import { config } from "md-editor-v3";

import App from "./App.vue";
import router from "./app/router";

import "./shared/styles/base.css";

config({
    markdownItConfig(md) {
        md.set({
            html: false,
        });
    },
});

createApp(App).use(router).mount("#app");
