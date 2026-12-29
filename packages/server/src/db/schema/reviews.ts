import { sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { CodeReview, ReviewCheck, ReviewEntry } from "@flowistry/core";
import { tickets } from "./tickets.js";
import { repositories } from "./repositories.js";

export const ticketBranches = pgTable("ticket_branches", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  target: text("target").notNull(),
  base: text("base").notNull(),
  head: text("head").notNull(),
  merged: boolean("merged").notNull().default(false),
}, t => [uniqueIndex("ticket_branch_active").on(t.ticketId, t.repositoryId, t.target).where(sql`not ${t.merged}`)]);

export const codeReviews = pgTable("code_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: serial("number").notNull().unique(),
  branchId: uuid("branch_id").notNull().references(() => ticketBranches.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  status: text("status").$type<CodeReview["status"]>().notNull().default("open"),
  revision: integer("revision").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [uniqueIndex("review_active").on(t.branchId).where(sql`${t.status} not in ('closed','merged')`)]);

export const reviewRevisions = pgTable("review_revisions", {
  reviewId: uuid("review_id").notNull().references(() => codeReviews.id, { onDelete: "cascade" }),
  number: integer("number").notNull(),
  base: text("base").notNull(),
  head: text("head").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  checks: jsonb("checks").$type<ReviewCheck[]>().notNull(),
  entries: jsonb("entries").$type<ReviewEntry[]>().notNull().default([]),
  summary: text("summary").notNull().default(""),
}, t => [primaryKey({ columns: [t.reviewId, t.number] })]);
