import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "~/notifications/notifications-page";

export const Route = createFileRoute("/admin/notifications")({ component: NotificationsPage });
