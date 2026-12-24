/** Icon vocabulary shared by boards, board columns, ticket types and ticket field groups; web maps names to components. */
export const ticketStatusIcons = [
  "kanban", "circle-dashed", "circle-dot", "circle-play", "circle-pause", "circle-check", "circle-x",
  "rocket", "eye", "hourglass", "archive", "flag", "zap", "star",
  "search", "microscope", "flask", "lightbulb", "book", "clipboard-check", "pencil-ruler",
  "file-text", "timer", "send", "package", "shield-check", "sparkles", "bug", "gauge", "check-check", "image",
] as const;
export type TicketStatusIcon = (typeof ticketStatusIcons)[number];

/** Fixed palette shared by boards, board columns, ticket types and ticket field groups; names map to Tailwind classes in web. */
export const ticketStatusColors = [
  "slate", "red", "orange", "amber", "green", "teal", "cyan", "blue", "indigo", "violet", "pink",
] as const;
export type TicketStatusColor = (typeof ticketStatusColors)[number];
