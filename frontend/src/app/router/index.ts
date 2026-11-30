import { createRouter, createWebHistory } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";

import MainLayout from "@/shared/components/MainLayout.vue";

import GeneralPage from "@/pages/GeneralPage.vue";
import FolderPage from "@/pages/FolderPage.vue";
import AboutPage from "@/pages/AboutPage.vue";
import ImagesPage from "@/pages/ImagesPage.vue";
import MemoDetailPage from "@/pages/MemoDetailPage.vue";
import FolderDetailPage from "@/pages/FolderDetailPage.vue";
import AdminLoginPage from "@/pages/AdminLoginPage.vue";
import MemoEditorPage from "@/pages/MemoEditorPage.vue";

const router = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),

    routes: [
        {
            path: "/",
            component: MainLayout,

            children: [
                {
                    path: "",
                    name: "general",
                    component: GeneralPage,
                },
                {
                    path: "memos/:id",
                    name: "memo-detail",
                    component: MemoDetailPage,
                },
                {
                    path: "folders",
                    name: "folders",
                    component: FolderPage,
                },
                {
                    path: "folders/:id",
                    name: "folder-detail",
                    component: FolderDetailPage,
                },
                {
                    path: "about",
                    name: "about",
                    component: AboutPage,
                },
                {
                    path: "images",
                    name: "images",
                    component: ImagesPage,
                    meta: { requiresAdmin: true },
                },
                {
                    path: "admin/login",
                    name: "admin-login",
                    component: AdminLoginPage,
                },
            ],
        },
        {
            path: "/memos/new",
            name: "memo-create",
            component: MemoEditorPage,
            meta: { requiresAdmin: true },
        },
        {
            path: "/memos/:id/edit",
            name: "memo-edit",
            component: MemoEditorPage,
            meta: { requiresAdmin: true },
        },
    ],

    scrollBehavior(_to, _from, savedPosition) {
        return savedPosition ?? { top: 0 };
    },
});

router.beforeEach(async (to) => {
    const { state, refreshAuth } = useAuth();

    if (
        !state.initialized ||
        to.name === "admin-login" ||
        to.meta.requiresAdmin
    ) {
        await refreshAuth();
    }

    if (to.meta.requiresAdmin && !state.isAdmin) {
        return { name: "general" };
    }

    if (to.name === "admin-login") {
        if (state.isAdmin || !state.rgbVerified) {
            return { name: "general" };
        }
    }

    return true;
});

export default router;
