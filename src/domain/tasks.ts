/** Kinds of follow-up task the app can create (pattern actions). Nothing is sent outside the app. */
export const TASK_KINDS = ["warn_drivers", "notify_shop", "work_order", "coaching", "coaching_video", "toolbox_talk", "review", "safety_plan", "task"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
