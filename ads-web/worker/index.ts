// Worker entry: JSON API for the dashboard + cron triggers. Static files in dist/ are served by Cloudflare before this runs.

import { deleteProduction, listProduction, saveProduction, validateProduction } from './production.ts';
import { deleteSubstitute, listSubstitutes, saveSubstitute, subKey } from './substitutes.ts';
import { campaignPosts } from './adCreatives.ts';
import { MetaClient } from '../../ads-engine/src/meta.ts';
import { applyDecisions, sumBudget } from '../../ads-engine/src/apply.ts';
import type { Entity, Level, Window } from '../../ads-engine/src/types.ts';
import { authenticate } from './auth.ts';
import { canWrite, roleOf, type Role } from './roles.ts';
import { deleteUser, loadUsers, normaliseEmail, ownerEmails, parseRole, roleMap, saveUser } from './users.ts';
import { accessStatus, syncAccess } from './access.ts';
import { syncCampaignCosts, syncCosts } from './costs.ts';
import { CampaignCostIndex, tierEconomics, type CampaignCost, type CostTier } from './campaignCosts.ts';
import {
  applyMoves, audit, codOf, deleteSection, loadCampaignCosts, deleteWebCost, saveWebCost, insertRun, lastRun, listAudit, listRuns, loadCampaignSettings, loadCostRows, loadCosts, loadSections, loadSettings,
  loadStages, loadState, saveCampaignSetting, saveCampaignSettings, auditMany, campaignHistory, saveSection, saveSettings, saveStage,
} from './db.ts';
import { ECONOMICS_WINDOW, sectionMap, sectionTotals } from './engine.ts';
import { MockMeta } from './mock.ts';
import { DEFAULT_SECTION_ID, WEB_TAB, campaignEconomics, economics, profitRange, suggestProducts, type CampaignSetting, type Cod, type CostRow, type Economics, type Section } from './model.ts';
import { capChanges, DUP_RAMP_TO, DUP_START_BUDGET, FREE_INCREASE_BELOW, INCREASE_GAP_HOURS, MAX_COPY_OBJECTS, planRun, provenWinners, runAutomation, shopBreakeven, spaceIncreases, WINNER_MAX_BUDGET, zeroMetrics, type MetaLike } from './run.ts';
import type { BreakevenSource } from './breakevens.ts';
import { morningDecision, morningDone, yesterdayFileIn } from './morningRun.ts';
import { buildIdeas } from './ideas.ts';
import { explainActual, explainDay, explainOrders } from './salesReport.ts';
import { campaignDay } from './transactions.ts';
import { makeTierResolver } from './costing.ts';
import { loadUnitCosts, searchCatalogCodes } from './unitCosts.ts';
import { bkkDate, loadConversionHours, lockedHourDays, saveConversionDay, syncConversionHours, txCosting, windowDates } from './conversionStore.ts';
import { addCompetitorCheck, deleteCompetitor, deleteCompetitorAd, listCompetitors, saveCompetitor, saveCompetitorAd } from './competitors.ts';
import { friendlyD1Error, friendlyMetaError, insertBudgetChanges, loadMetaData, MetaCacheError, patchCachedEntity, recentBudgetChanges, type MetaData } from './metadata.ts';
import { PRIVACY_HTML } from './privacy.ts';
import { deletionStatusPage, handleDeletionCallback } from './dataDeletion.ts';
import { autoDays, LATE_DAYS, LATE_DRY, LATE_LIVE, LATE_MAX_DAYS, LATE_SWITCH, lateAction, lateBills, lateDays, lateStep, newLateJob, type LateJob } from './lateBills.ts';
import { parseRange, salesData } from './sales.ts';
import { pagesLine, pageTotals, shopTotals, type ShopTotals } from './shopTotals.ts';
import { fillItems } from './fillItems.ts';
import { refreshBill } from './refreshBill.ts';
import { setBillTotal } from './billDiscount.ts';
import { choosePage, fillPages, isMain, loadSplit, pageBills, PAGES, recordKnownMain, savePages, secondCampaigns, secondPageSpend, setSplit, signStep, type BillPage, type SecondSpend, type ShopPage, type SplitState } from './pageSplit.ts';
import { listImportMaps, profitData, saveImportMap, saveMpOrders, validateMpOrders, type CampaignSpend, type DaySpend } from './mpOrders.ts';
import { opsFacts, opsText } from './opsDigest.ts';
import { addReturns, decideReturn, listReturns, parseFacebookReturn, scanFacebookReturn, scanReturn, validateReturns } from './stockReturns.ts';
import { confirmAndWrite, decideSheetReturns, listSheetReturns, syncSheetReturns, syncSheetStatus } from './sheetReturns.ts';
import { deleteMove, gosellCut, saveMoves, stockData, syncRoundStock, validateMoves, addStockCode, removeStockCode } from './stock.ts';
import { deletePurchase, findOrders, ledger, listPurchases, orderTerms, purchaseExtra, purchaseLines, savePayments, savePurchase, setMissing, validateMissing, validatePayments, validatePurchase } from './purchase.ts';
import { applySync, catalogMeta, catalogRows, catalogSheetId, createWebSkus, deleteImage, deleteWebSku, discoverTabs, imageKey, imageResponse, parseSheetId, proxyImage, saveCatalogSheetId, saveAlias, saveImageLink, saveLabels, savePrices, saveSizeSuppliers, saveSuppliers, saveUploadedImage, sheetCsv, updateWebSku, validateSizeSuppliers, validateSync } from './catalog.ts';
import { DISCORD_PERSONA, pushDiscord } from '../../ads-engine/src/notify.ts';
import { chatDay, chatDayText, chatSummary, purgeChats, reRedactChats } from './chatLog.ts';
import * as studio from './studio.ts';
import * as trial from './playbookTrial.ts';
import * as grokAds from './grokAds.ts';
import { loadTaskInputs, planTasks, TASK_LABEL, VARIABLES } from './grokTasks.ts';
import { loadLessons } from './realLessons.ts';
import { brief, remindText, waitingToRemind } from './grokLoop.ts';
import { aiEnabled, askAI, botErrors, botRateText, citeKey, INSIGHT_SYSTEM, insightPrompt, transcript, type Conversation } from './chatInsights.ts';
import { editKb, fixedBefore, kbMessage, kbModal, rewriteKb, kbPasteText, listKb, markApplied, postBot, proposeItems, repeatsText, setKbStatus, speaker, type KbItem } from './botKb.ts';
import { checkDoc, docIdFrom, docLive, docText, loadDocSettings, saveDocSettings, serviceEmail, writeDoc } from './botKbDoc.ts';
import { closeCase, customerName, serviceAlerts, servicePreview } from './serviceAlert.ts';
import { familyStats, postIdeas, postIdeasText, spendForUploadedDays } from './postIdeas.ts';
import { dayNet, goalLastDay, goalStatus, monthDates, nextCap, type DayNet, type GoalStatus } from './goal.ts';
import { approvalsEnabled, blockedByKillSwitch, claimDup, editMessage, expireOld, idList, postToDeciders, recentlyAsked, postProposal, postUploadReminder, saveProposals, uploadReminderMessage, verifyDiscord, type Proposal } from './discord.ts';
import { hourCheck, hourCheckText } from './hourCheck.ts';
import { syncP365Costs } from './p365Costs.ts';
import { loadLog as loadPushLog, loadPlaces, loadPushState, pushStep, savePushState, type PushMode } from './stockPush.ts';
import { AUTO_BY, compareDay, DRY_KEY, fetchAction, fetchOn, LIVE_KEY, loadJob, manualFileFor, newJob, p365Deps, saveJob, setFetchOn, step as fetchJobStep, uploadedBy, type FetchJob } from './p365Fetch.ts';
import { applyCardCorrections, CARD_REASON, cardCorrectionOn, cardCorrections } from './billCards.ts';
import { actualByCampaign, duplicateBills, loadExcluded, loadOrders, loadUploads, normaliseOrders, oddPriceBills, oddPriceWhy, orderFees, recreditDates, saveExcluded, saveOrders, type UploadedOrder } from './p365.ts';
import { loadRepeat, repeatLine } from './repeatBuyers.ts';
import { catalogFor, checkNotes, loadNote, loadNotes, markFill, noteDays, withCatalog } from './orderNotes.ts';
import { applyFill, call as p365Call, findDraft, isPiaBillSku, planFill, sessionStatus, P365Error } from './p365fill.ts';
import { cleanupDrafts, cleanupOn, setCleanup } from './draftCleanup.ts';
import { correctionOn, previewCorrections, setCorrection } from './noteCorrection.ts';
import { caseForwardStatus, setCaseForward } from './caseForward.ts';
import { accuracy, auditStep } from './fillAudit.ts';
import { autoFillNote, autoFillOn, cronSweep, customerFor, loadMisses, postOrderChannel, setAutoFill, sweepNotes, tell, tellMiss } from './autoFill.ts';
import { loadCapi, recentPurchases, saveCapi, sendOne, syncPurchases } from './metaPurchases.ts';
import { captureSource, planNotePurchases } from './notePurchases.ts';
import { dayOrders, reconcile } from './orderDay.ts';
import { adjustCampaignMetrics, adjustmentDays, loadAdjustments, seedFromSent, subtractAdjustments } from './metaAdjust.ts';
import { buildEnabled, checkBuilds, listRequests, modalValues, postPicker, registerCommand, requestInteraction, syncTitles } from './featureRequests.ts';
import * as imageAi from './openaiImage.ts';
import * as autopilot from './autopilot.ts';
import { retryMetaLimit } from './metaRetry.ts';
import { findIssues, gatherFacts, watchMessage } from './watchdog.ts';
import { digestText, gatherDigest } from './adsDigest.ts';
import { inboxStep, redoTasks, refineReject, rejectModal, saveReject, saveStopNote, teamStopFor } from './teamInbox.ts';
import * as brain from './brain.ts';
import { shadowStats, shadowStep } from './noteShadow.ts';
import { aiCostFacts, aiCostText } from './aiCost.ts';
import { closeCase as closeBillCase, keyMatches, readClose, recentClosed } from './caseDone.ts';
import { autoReadyMode, autoSendMode, readySweep, dryList as autoSendDry, WAIT_MIN as AUTO_SEND_WAIT } from './autoSend.ts';
import { nameHashes, pageOf, receiveWebhook, referralSummary, setupWebhook, verifyChallenge, webhookStatus } from './webhook.ts';
import { BadRequest, validateWebCost, validateCampaignSetting, validateSection, validateSettings, validateStage } from './validate.ts';

export interface Env {
  DB: D1Database;
  /** The built dashboard (dist); /webhook/uni.jpg serves the bot's picture from it */
  ASSETS?: Fetcher;
  META_ACCESS_TOKEN?: string;
  META_AD_ACCOUNT_ID: string;
  /** Page two's ad account, spend read only (pageSplit.ts) */
  META_AD_ACCOUNT_ID_2?: string;
  META_API_VERSION?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  LINE_CHANNEL_ACCESS_TOKEN?: string;
  LINE_TO?: string;
  DISCORD_WEBHOOK_URL?: string;
  /** Discord bot (buttons): token is a secret, the other two are vars */
  DISCORD_BOT_TOKEN?: string;
  DISCORD_APP_PUBLIC_KEY?: string;
  DISCORD_CHANNEL_ID?: string;
  DISCORD_DECIDER_IDS?: string;
  /** #meta-chat channel webhook: the daily chat report */
  DISCORD_CHAT_WEBHOOK_URL?: string;
  /** #report channel: the morning back-office report (falls back to DISCORD_WEBHOOK_URL) */
  DISCORD_REPORT_WEBHOOK_URL?: string;
  /** AI read of the chats (chatInsights.ts); company Anthropic account */
  ANTHROPIC_API_KEY?: string;
  /** OpenAI image API for the image room (worker/openaiImage.ts); unset = off */
  OPENAI_API_KEY?: string;
  OPENAI_IMAGE_MODEL?: string;
  /** Messenger echo app ids: admins (Meta inbox, Page365) vs Meta's Business AI — labels in the chat reads */
  CHAT_HUMAN_APP_IDS?: string;
  CHAT_BOT_APP_IDS?: string;
  /** Who pastes the approved answers into Business AI each Monday (Fear); tagged and may press "ใส่บอทแล้ว" */
  DISCORD_KB_UPDATER_IDS?: string;
  /** Google service account JSON key that writes the answer bank into the Doc Business AI reads (botKbDoc.ts). */
  GOOGLE_SA_KEY?: string;
  /** #meta-chat: the bot posts everything about chats and the answer bank here (needs View + Send there) */
  DISCORD_CHAT_CHANNEL_ID?: string;
  /** #studio-training: playbook trial results */
  DISCORD_STUDIO_CHANNEL_ID?: string;
  /** Discord "service ลูกค้า" (secret webhook URL, the switch) and who answers there (Fear) — worker/serviceAlert.ts */
  DISCORD_SERVICE_WEBHOOK_URL?: string;
  DISCORD_SERVICE_IDS?: string;
  CHAT_AI_MODEL?: string;
  /** ห้องฝึก caption agent model (worker/studio.ts); default claude-opus-5-5 */
  STUDIO_AI_MODEL?: string;
  /** ห้องฝึก pair judge + ad screening model (studio.CHEAP_JOBS); default claude-haiku-5-5 */
  STUDIO_CHEAP_MODEL?: string;
  /** Discord user IDs allowed to press the buttons (comma separated); empty = anyone in the channel */
  DISCORD_APPROVER_IDS?: string;
  /** Discord user IDs who upload Page365 (เคน from 2026-10-16, was มอส); tagged at 10:00 if the file is missing, may press the upload buttons */
  DISCORD_UPLOADER_IDS?: string;
  /** Feature requests (/ไอเดีย, worker/featureRequests.ts): forum channel (empty = off) and who decides (Benz) */
  DISCORD_APP_ID?: string;
  DISCORD_REQUEST_CHANNEL_ID?: string;
  DISCORD_REQUEST_DECIDER_IDS?: string;
  DISCORD_REQUEST_COMMAND_CHANNEL_ID?: string;
  IDEA_ROUTINE_ID?: string;
  IDEA_ROUTINE_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_TOKEN?: string;
  /** Page365 login the Worker uses to fill drafts (secret; see worker/p365fill.ts) and the shop's page id */
  P365_COOKIE?: string;
  P365_PAGE_ID?: string;
  DISCORD_ORDER_WEBHOOK_URL?: string;
  /** Bill cases also go to Max's bot อูนิ (worker/caseForward.ts; both secrets + the switch on the Log tab) */
  UNI_CASE_WEBHOOK_URL?: string;
  UNI_CASE_WEBHOOK_KEY?: string;
  /** model that reads shipping addresses out of the chat (worker/addressReader.ts; key: ANTHROPIC_API_KEY below) */
  ADDRESS_MODEL?: string;
  ADDRESS_MODEL_HARD?: string;
  /** Messenger webhook (see worker/webhook.ts): app id is a var, the other two are secrets */
  META_APP_ID?: string;
  META_APP_SECRET?: string;
  META_WEBHOOK_VERIFY_TOKEN?: string;
  /** Owners (comma separated) — always allowed to manage users */
  OWNER_EMAILS?: string;
  /** Cloudflare Access sync (see worker/access.ts): token is a secret, the other two are vars */
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_ACCESS_POLICY_ID?: string;
  /** Local development only (.dev.vars) */
  DEV_MOCK_META?: string;
  DEV_BYPASS_AUTH?: string;
}

/** 20:00 Bangkok rule run. */
/** Shop-wide daily budget left under the cap (Settings), for a new "(Grok)" campaign. */
async function budgetRoom(env: Env): Promise<number> {
  const [settings, entities] = await Promise.all([loadSettings(env.DB), metaFor(env).listEntities()]);
  return settings.guardrails.max_total_daily_budget - sumBudget(entities);
}

async function editStudioMessage(env: Env, messageId: string, content: string, components: unknown[] = []): Promise<void> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_STUDIO_CHANNEL_ID) return;
  await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_STUDIO_CHANNEL_ID}/messages/${messageId}`, {
    method: 'PATCH', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: content.slice(0, 2000), components }),
  }).catch(() => null);
}

/**
 * Claims a "(Grok)" proposal and builds the ad (the ✅ press and autopilot share this). `claimed: false` = someone
 * else has it / it's decided (status says which). Kill switch is checked by the callers.
 */
async function claimAndLaunchGrok(env: Env, setId: number, who: string): Promise<{ claimed: false; status: string | null } | { claimed: true; r: grokAds.LaunchResult }> {
  const at = new Date().toISOString();
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  const claimed = await env.DB.prepare(
    `UPDATE grok_ads SET status = 'working', decided_by = ?2, claimed_at = ?3
      WHERE set_id = ?1 AND (status IN ('proposed', 'failed') OR (status = 'working' AND (claimed_at IS NULL OR claimed_at < ?4)))`,
  ).bind(setId, who, at, stale).run();
  if (!claimed.meta.changes) {
    const g = await env.DB.prepare(`SELECT status FROM grok_ads WHERE set_id = ?1`).bind(setId).first<{ status: string }>();
    return { claimed: false, status: g?.status ?? null };
  }
  const cfg = await grokAds.loadStudioAds(env.DB);
  const r = await grokAds.launchSet(env, retryMetaLimit(metaFor(env)) as unknown as grokAds.GrokMeta, cfg, setId, () => budgetRoom(env))
    .catch((err: any) => ({ ok: false, text: String(err?.message ?? err) }));
  await audit(env.DB, who === autopilot.AUTO_WHO ? 'autopilot' : `discord:${who}`, r.ok ? 'grokad.launched' : 'grokad.failed', String(setId), { text: r.text });
  if (r.ok) await grokAds.stageGrok(env.DB).catch(() => []);
  return { claimed: true, r };
}

/** Today's ads digest (adsDigest.ts) in the ads channel, tagging the deciders; the webhook without a tag if no bot. */
async function postAdsDigest(env: Env): Promise<{ text: string; posted: boolean }> {
  const d = await gatherDigest(env.DB);
  let posted = false;
  let text = digestText(d);
  if (approvalsEnabled(env)) posted = await postToDeciders(env, (mention) => (text = digestText(d, mention)));
  else if (env.DISCORD_WEBHOOK_URL) posted = await pushDiscord(text, env.DISCORD_WEBHOOK_URL).catch(() => false);
  await audit(env.DB, 'ai', 'ads.digest', d.date, { posted, launched: d.launched.length, copies: d.copies.length, paused: d.paused.length });
  return { text, posted };
}

/** The central brain (brain.ts): the week's facts → Claude → bounded changes, a note in D1 and Discord. */
async function runBrain(env: Env, trigger: string, opts: { dry?: boolean } = {}): Promise<{ plan: brain.BrainPlan; applied: string[]; text: string; facts: brain.BrainFacts }> {
  const since7 = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [g, ideas, settings, cfg, img, ap, lastRun, launched, graduated, stoppedRows, notes, last] = await Promise.all([
    loadGoal(env), buildPostIdeas(env), loadSettings(env.DB), grokAds.loadStudioAds(env.DB), imageAi.loadImageAi(env.DB), autopilot.loadAutopilot(env.DB),
    env.DB.prepare('SELECT report FROM runs WHERE dry_run = 0 ORDER BY run_at DESC LIMIT 1').first<{ report: string }>(),
    env.DB.prepare(`SELECT count(*) n FROM audit WHERE action = 'grokad.launched' AND at >= ?`).bind(since7).first<{ n: number }>(),
    env.DB.prepare(`SELECT count(*) n FROM audit WHERE action = 'campaign.stage' AND at >= ? AND detail LIKE '%Grok%' AND (detail LIKE '%"to":"testing"%' OR detail LIKE '%"to":"winning"%')`).bind(since7).first<{ n: number }>(),
    env.DB.prepare(`SELECT detail FROM audit WHERE action = 'grokad.stopped' AND at >= ?`).bind(since7).all<{ detail: string }>(),
    env.DB.prepare(`SELECT author, text FROM team_notes ORDER BY at DESC LIMIT 5`).all<{ author: string; text: string }>().then((r) => r.results).catch(() => []),
    env.DB.prepare('SELECT text FROM brain_notes ORDER BY at DESC LIMIT 1').first<{ text: string }>().catch(() => null),
  ]);
  const lessons = await loadLessons(env.DB, TASK_LABEL, studio.HOOKS, ideas.breakeven).catch(() => null);
  let dailyNow: number | null = null;
  try { dailyNow = Number(JSON.parse(lastRun?.report ?? '{}').totals?.daily_budget_after) || null; } catch { /* none */ }
  const facts: brain.BrainFacts = {
    ...brain.monthView(g, bkkDate(0)),
    mer_7d: g.mer_7d, gross_margin: g.gross_margin, breakeven: ideas.breakeven ?? null,
    families: (ideas.families ?? []).slice(0, 15).map((f: any) => ({ family: f.family, label: f.label, orders: f.orders, pieces: f.pieces, spend: Math.round(f.spend), roas: f.roas === null ? null : Math.round(f.roas * 100) / 100, net_before_ads: Math.round(f.net_before_ads) })),
    picture_lessons: lessons?.image_lines ?? [], caption_lessons: lessons?.caption_lines ?? [],
    tests: { running: await grokAds.testSlotsUsed(env.DB), slots: cfg.max_active, launched_7d: launched?.n ?? 0, graduated_7d: graduated?.n ?? 0,
      stopped_7d: stoppedRows.results.reduce((t, r) => { try { return t + (JSON.parse(r.detail).sets?.length ?? 0); } catch { return t; } }, 0) },
    budget: { total_daily_cap: settings.guardrails.max_total_daily_budget, daily_now: dailyNow },
    settings_now: { scale_mer: settings.goal.scale_mer, test_budget: cfg.budget, images_per_day: img.max_per_day },
    team_notes: notes.map((n) => `${n.author}: ${n.text.slice(0, 200)}`), last_brain: last?.text ?? null,
  };
  const pr = brain.brainPrompt(facts);
  // 4,000 tokens at high effort left the JSON cut off (1 Dec: two dry runs came back empty) → more room, and an empty
  // answer is an error, never an "ไม่ปรับอะไร" note in Discord.
  const out = await studio.askClaude(env, pr.system, [{ type: 'text', text: pr.user }], 16000, 'high', 'playbook');
  const plan = brain.parsePlan(out.text, new Set(facts.families.map((f) => f.family.toUpperCase())));
  if (!plan.summary) throw new Error(`สมองกลาง: AI ตอบไม่ครบ อ่านไม่ออก (${out.text.length} ตัวอักษร, ท้าย: ${out.text.slice(-120)}) — ลองใหม่`);
  const applied: string[] = [];
  if (ap.brain && !opts.dry) {
    const before = await brain.loadBrainChoice(env.DB);
    await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('brain', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify({ focus: plan.focus, avoid: plan.avoid, at: new Date().toISOString() })).run();
    if (plan.focus.join() !== before.focus.join()) applied.push(`ดันกลุ่ม (แอดทดสอบทำก่อน): ${plan.focus.join(', ') || '— ไม่มี'}${before.focus.length ? ` (เดิม ${before.focus.join(', ')})` : ''}`);
    if (plan.avoid.join() !== before.avoid.join()) applied.push(`พักกลุ่ม (ไม่ทำแอดทดสอบใหม่): ${plan.avoid.join(', ') || '— ไม่มี'}${before.avoid.length ? ` (เดิม ${before.avoid.join(', ')})` : ''}`);
    if (plan.settings.scale_mer !== undefined && plan.settings.scale_mer !== settings.goal.scale_mer) {
      await saveSettings(env.DB, { ...settings, goal: { ...settings.goal, scale_mer: plan.settings.scale_mer } });
      applied.push(`เกณฑ์ขยายเพดานงบ (MER จริง 7 วัน): ${settings.goal.scale_mer} → ${plan.settings.scale_mer}`);
    }
    if (plan.settings.test_budget !== undefined && plan.settings.test_budget !== cfg.budget) {
      await grokAds.saveStudioAds(env.DB, { budget: plan.settings.test_budget });
      applied.push(`งบเริ่มแอดทดสอบ: ${cfg.budget} → ${plan.settings.test_budget} บาท/วัน`);
    }
    if (plan.settings.images_per_day !== undefined && plan.settings.images_per_day !== img.max_per_day) {
      await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('studio_image_ai', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify({ ...img, max_per_day: plan.settings.images_per_day })).run();
      applied.push(`ภาพที่ระบบทำต่อวัน: ${img.max_per_day} → ${plan.settings.images_per_day}`);
    }
    if (applied.length) await audit(env.DB, 'brain', 'brain.apply', 'settings', { applied, before: { ...before, scale_mer: settings.goal.scale_mer, test_budget: cfg.budget, images_per_day: img.max_per_day } });
  }
  const ids = idList(env.DISCORD_APPROVER_IDS);
  const text = brain.brainText(plan, ap.brain ? applied : [...(plan.focus.length ? [`(เสนอ) ดันกลุ่ม ${plan.focus.join(', ')}`] : []), ...(plan.avoid.length ? [`(เสนอ) พักกลุ่ม ${plan.avoid.join(', ')}`] : [])], ids.map((id) => `<@${id}>`).join(' '));
  if (!opts.dry) {
    await env.DB.prepare('INSERT INTO brain_notes (at, trigger, facts, plan, applied, text) VALUES (?, ?, ?, ?, ?, ?)').bind(new Date().toISOString(), trigger, JSON.stringify(facts), JSON.stringify(plan), JSON.stringify(applied), text).run();
    if (env.DISCORD_BOT_TOKEN && env.DISCORD_CHANNEL_ID) await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, {
      method: 'POST', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text, allowed_mentions: { users: ids } }),
    }).catch(() => null);
  }
  return { plan, applied, text, facts };
}

/** Watchdog (watchdog.ts): today's facts and what is wrong. `post` = tag Benz and Max when something is (or always, for a test). */
/** The watchdog's Discord post, tagging Benz and Max when there are issues (none = the test message). */
async function postWatch(env: Env, issues: string[]): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CHANNEL_ID) return false;
  const ids = idList(env.DISCORD_APPROVER_IDS);
  const mention = ids.map((id) => `<@${id}>`).join(' ');
  const content = issues.length ? watchMessage(issues, mention) : '✅ **ยามเฝ้าระบบ (ทดสอบ):** ทุกส่วนทำงานปกติ — วันจริงที่ปกติ ยามจะไม่โพสต์อะไรค่ะ';
  const res = await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, {
    method: 'POST', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { users: issues.length ? ids : [] } }),
  }).catch(() => null);
  return !!res?.ok;
}

async function watchdog(env: Env, opts: { post?: 'issues' | 'always' | 'never' } = {}): Promise<{ issues: string[]; posted: boolean; facts: unknown }> {
  const facts = await gatherFacts(env.DB, {
    p365Login: () => (env.P365_COOKIE ? sessionStatus(env as any) : Promise.resolve(null)),
    openaiKey: !!(await imageAi.withOpenAiKey(env)).OPENAI_API_KEY, yesterday: bkkDate(1),
  });
  const issues = findIssues(facts);
  const mode = opts.post ?? 'issues';
  let posted = false;
  if (mode !== 'never' && (issues.length || mode === 'always')) posted = await postWatch(env, issues);
  await audit(env.DB, 'watchdog', 'watchdog.run', 'system', { issues: issues.length, posted, text: issues.map((i) => i.slice(0, 200)) });
  return { issues, posted, facts };
}

/** Up to this many "(Grok)" proposals launched per hourly run (≈ 8 Meta calls each). Benz 2026-12-10: 20 pictures a day
 * but one launch an hour left 17 waiting ("รูปเยอะแยะไม่เห็น ads มันจะเปิดเพิ่มให้เลย" → 3, then "เปิดมากกว่านี้ก็ได้" → 6). The first failure ends the run;
 * a failed or half-done one is picked up again after 30 minutes (nextGrok). */
const AUTO_GROK_PER_RUN = 6;
/** Pictures the hourly studio run makes (was 1). */
const IMAGES_PER_RUN = 4; // 12 work-hour runs × 4 ≥ the 40/day cap (Benz 10 Dec)

/** Proposals nobody answered for 12 h: one message in #studio-training tagging the deciders (grokLoop.waitingToRemind). */
async function remindWaiting(env: Env): Promise<void> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_STUDIO_CHANNEL_ID || (await autopilot.loadAutopilot(env.DB)).grok) return;
  const { results } = await env.DB.prepare(`SELECT set_id, code, announced_at FROM grok_ads WHERE status = 'proposed' ORDER BY announced_at`).all<{ set_id: number; code: string; announced_at: string | null }>();
  const last = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'grok_remind_at'`).first<{ value: string }>().catch(() => null);
  const now = new Date();
  const waiting = waitingToRemind(results, last?.value ?? null, now);
  if (!waiting.length) return;
  const mention = idList(env.DISCORD_DECIDER_IDS).map((id) => `<@${id}>`).join(' ');
  const id = await postBot({ ...env, DISCORD_CHAT_CHANNEL_ID: env.DISCORD_STUDIO_CHANNEL_ID }, { content: remindText(waiting, mention) }, true);
  if (!id) return;
  await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('grok_remind_at', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(now.toISOString()).run();
  await audit(env.DB, 'ai', 'grokad.remind', 'grok_ads', { sets: waiting.map((w) => w.set_id) });
}

/** Autopilot: launch the oldest open "(Grok)" proposals and say so in Discord. */
async function autoGrok(env: Env): Promise<void> {
  for (let i = 0; i < AUTO_GROK_PER_RUN; i++) if (!(await autoGrokOne(env))) return;
}

/** One launch; false = nothing launched (none waiting, switched off, or it failed), so the run stops. */
async function autoGrokOne(env: Env): Promise<boolean> {
  const ap = await autopilot.loadAutopilot(env.DB);
  if (!ap.grok || (await loadSettings(env.DB)).kill_switch) return false;
  const next = await autopilot.nextGrok(env.DB);
  if (!next) return false;
  const out = await claimAndLaunchGrok(env, next.set_id, autopilot.AUTO_WHO);
  if (!out.claimed) return false;
  const g = await env.DB.prepare(`SELECT code, message_id FROM grok_ads WHERE set_id = ?1`).bind(next.set_id).first<{ code: string; message_id: string | null }>();
  if (!out.r.ok) {
    // A failure stays in #studio-training with a retry button (and goes into the watchdog's list).
    if (env.DISCORD_BOT_TOKEN) await postBot({ ...env, DISCORD_CHAT_CHANNEL_ID: env.DISCORD_STUDIO_CHANNEL_ID || env.DISCORD_CHAT_CHANNEL_ID },
      { content: `🤖 ออโต้ลงแอดทดสอบ (Grok) ${g?.code ?? ''} ชุด#${next.set_id} ไม่สำเร็จ · ${out.r.text}`.slice(0, 1900), components: grokRetryButtons(next.set_id) }).catch(() => null);
    return false;
  }
  // The proposal keeps its picture and caption; only its buttons go (nobody needs to press).
  if (g?.message_id && env.DISCORD_BOT_TOKEN && env.DISCORD_STUDIO_CHANNEL_ID) {
    await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_STUDIO_CHANNEL_ID}/messages/${g.message_id}`, {
      method: 'PATCH', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ components: [] }),
    }).catch(() => null);
  }
  await announceNewPost(env, next.set_id, out.r.text).catch((err) => console.error('announce post', err));
  return true;
}

/**
 * Benz 2026-11-30 ("มันจะบอกเลยไหม เปิดโพสต์ใหม่อะไรเองบ้าง"): every post the system opens by itself is posted in the
 * ads channel at once — the picture, the caption and the campaign — tagging the deciders, next to the 20:00 digest.
 */
async function announceNewPost(env: Env, setId: number, launchText: string): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CHANNEL_ID) return false;
  const s = await env.DB.prepare(`SELECT s.code, s.caption_text, c.full, c.mime FROM creative_sets s JOIN creative_candidates c ON c.id = s.image_id WHERE s.id = ?1`)
    .bind(setId).first<{ code: string; caption_text: string | null; full: ArrayBuffer | number[] | null; mime: string | null }>();
  if (!s) return false;
  const ids = idList(env.DISCORD_DECIDER_IDS);
  const caption = String(s.caption_text ?? '').trim();
  const content = [
    `🆕 **ระบบเปิดโพสต์ใหม่เอง** — ${s.code} ชุด#${setId} (Grok) ${ids.map((id) => `<@${id}>`).join(' ')}`.trim(),
    launchText,
    '**แคปชัน:**',
    caption.length > 900 ? `${caption.slice(0, 900)}…` : caption,
  ].join('\n').slice(0, 1990);
  const form = new FormData();
  form.set('payload_json', JSON.stringify({ content, allowed_mentions: { users: ids } }));
  if (s.full) form.set('files[0]', new Blob([s.full instanceof ArrayBuffer ? s.full : Uint8Array.from(s.full)], { type: s.mime || 'image/jpeg' }), `set-${setId}.jpg`);
  const res = await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, { method: 'POST', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }, body: form });
  return res.ok;
}

/** Autopilot: copy the oldest open winner question (one per tick: up to ~40 Meta calls). */
async function autoDup(env: Env): Promise<void> {
  const ap = await autopilot.loadAutopilot(env.DB);
  if (!ap.dup || (await loadSettings(env.DB)).kill_switch) return;
  const next = await autopilot.nextDup(env.DB);
  if (!next) return;
  const p = await env.DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(next.id).first<Proposal>();
  if (!p) return;
  if ((await claimDup(env.DB, p.id, 'pending', autopilot.AUTO_WHO, new Date().toISOString())) !== 'ok') return;
  await copyWinner(env, p, autopilot.AUTO_WHO);
}

const grokRetryButtons = (setId: string | number) => [{ type: 1, components: [{ type: 2, style: 1, label: '🔁 ลองใหม่', custom_id: `grokad:${setId}:yes` }, { type: 2, style: 4, label: '❌ ไม่ลง', custom_id: `grokad:${setId}:no` }] }];

/** ❌ on a look-back post: the reason is kept, the campaign paused (a cut: allowed with the kill switch on too). */
async function grokRevNoSubmit(i: any, env: Env, ctx: ExecutionContext): Promise<Response> {
  const who = i.member?.user?.global_name || i.member?.user?.username || i.user?.username || 'ไม่ทราบชื่อ';
  const userId = String(i.member?.user?.id ?? i.user?.id ?? '');
  const approvers = idList(env.DISCORD_APPROVER_IDS);
  if (approvers.length && !approvers.includes(userId)) return json({ type: 4, data: { content: 'ปุ่มนี้ให้กดได้เฉพาะคุณแม็กซ์กับคุณเบ้นนะคะ 🙏', flags: 64 } });
  const setId = Number(String(i.data.custom_id).slice(10));
  const fix = (modalValues(i.data).fix ?? '').trim();
  const post = String(i.message?.content ?? '');
  const messageId = String(i.message?.id ?? '');
  const g = await saveStopNote(env.DB, { id: String(i.id), channel: String(i.channel_id ?? ''), set_id: setId, who, text: fix, at: new Date().toISOString() });
  if (!g) return json({ type: 7, data: { content: `${post}\nℹ️ แอดนี้ไม่ได้วิ่งอยู่แล้วค่ะ`.slice(0, 2000), components: [] } });
  await audit(env.DB, `discord:${who}`, 'grokad.review_no', String(setId), { fix });
  const head = `${post}\n❌ **ไม่ผ่าน** — ${who}\n📝 ให้แก้: ${fix}`;
  ctx.waitUntil((async () => {
    const stop = await teamStopFor(env);
    try {
      await stop.pause(g.campaign_id);
      await env.DB.prepare(`UPDATE grok_ads SET status = 'done' WHERE set_id = ?1`).bind(setId).run();
      await editStudioMessage(env, messageId, `${head}\n⏸ หยุดแคมนี้แล้วค่ะ · 🔁 ระบบจะทำภาพใหม่ของ ${g.code} ตามนี้ แล้วส่งมาให้กดอนุมัติก่อนลง`);
    } catch (err: any) {
      await editStudioMessage(env, messageId, `${head}\n⚠️ หยุดแคมไม่สำเร็จ (${String(err?.message ?? err).slice(0, 120)}) กดใหม่ได้ค่ะ`, grokAds.reviewButtons(setId));
    }
    if (env.ANTHROPIC_API_KEY) await refineReject(env.DB, (system, content) => studio.askClaude(env, system, content, 800, 'low', 'refine'), String(i.id), who, fix, post).catch(() => null);
  })());
  return json({ type: 7, data: { content: `${head}\n⏳ กำลังหยุดแอด…`.slice(0, 2000), components: [] } });
}

/** The "ต้องแก้อะไร" form of ❌: the proposal is closed, the reason kept for the next picture of that product. */
async function grokNoSubmit(i: any, env: Env, ctx: ExecutionContext): Promise<Response> {
  const who = i.member?.user?.global_name || i.member?.user?.username || i.user?.username || 'ไม่ทราบชื่อ';
  const userId = String(i.member?.user?.id ?? i.user?.id ?? '');
  const approvers = idList(env.DISCORD_APPROVER_IDS);
  if (approvers.length && !approvers.includes(userId)) return json({ type: 4, data: { content: 'ปุ่มนี้ให้กดได้เฉพาะคุณแม็กซ์กับคุณเบ้นนะคะ 🙏', flags: 64 } });
  const setId = Number(String(i.data.custom_id).slice(7));
  const fix = (modalValues(i.data).fix ?? '').trim();
  const post = String(i.message?.content ?? '');
  const before = post.split('\n').filter((l: string) => !/^(⏳|❌ \*\*ลงไม่สำเร็จ|🔧|⛔|ℹ️)/.test(l)).join('\n');
  const out = await saveReject(env.DB, { id: String(i.id), channel: String(i.channel_id ?? ''), set_id: setId, who, text: fix, at: new Date().toISOString() });
  if (!out.ok) return json({ type: 7, data: { content: `${before}\nตัดสินไปแล้วค่ะ`.slice(0, 2000), components: [] } });
  await audit(env.DB, `discord:${who}`, 'grokad.declined', String(setId), { fix });
  if (env.ANTHROPIC_API_KEY) ctx.waitUntil(refineReject(env.DB, (system, content) => studio.askClaude(env, system, content, 800, 'low', 'refine'), String(i.id), who, fix, post).catch((err) => console.error('refine reject', err)));
  return json({ type: 7, data: { content: `${before}\n❌ **ไม่ลง** — ${who}\n📝 ให้แก้: ${fix}\n🔁 ระบบจะทำภาพใหม่ของ ${out.code} ตามนี้ในรอบถัดไป แล้วส่งมาให้ดูอีกครั้งค่ะ`.slice(0, 2000), components: [] } });
}

/**
 * ✅ / ❌ on a "(Grok)" ad proposal in #studio-training: approvers only (Max, Benz). Discord gives 3 s for the answer,
 * so ✅ answers at once with no database call and does the kill-switch check, the claim and the launch afterwards,
 * editing the message with the result (2026-11-09: three presses hit "didn't respond in time" and stayed 'working').
 * A row left 'working' for 10 minutes (the background launch was cut off) may be claimed again.
 */
async function grokAdPress(i: any, env: Env, ctx: ExecutionContext, who: string, userId: string, approvers: string[]): Promise<Response> {
  if (approvers.length && !approvers.includes(userId)) return json({ type: 4, data: { content: `ปุ่มนี้ให้กดได้เฉพาะคุณแม็กซ์กับคุณเบ้นนะคะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
  const [, setId, choice] = String(i.data?.custom_id ?? '').split(':');
  const before = String(i.message?.content ?? '').split('\n').filter((l) => !/^(⏳|❌ \*\*ลงไม่สำเร็จ|🔧|⛔|ℹ️)/.test(l)).join('\n');
  const at = new Date().toISOString();
  const messageId = String(i.message?.id ?? '');
  // ❌ opens a form asking what to fix; the form's answer closes the proposal (grokNoSubmit).
  if (choice === 'no') return json({ type: 9, data: rejectModal(setId) });
  ctx.waitUntil((async () => {
    if ((await loadSettings(env.DB)).kill_switch) {
      await editStudioMessage(env, messageId, `${before}\n⛔ ตอนนี้เปิด kill switch อยู่ (หน้าตั้งค่า) — ยังไม่ลงให้นะคะ ปิดแล้วกดใหม่ได้ค่ะ`, grokAds.proposalButtons(Number(setId)));
      return;
    }
    const out = await claimAndLaunchGrok(env, Number(setId), who);
    if (!out.claimed) {
      await editStudioMessage(env, messageId, `${before}\nℹ️ ${out.status === 'working' ? 'กำลังสร้างอยู่แล้วค่ะ (มีคนกดไปแล้ว) ถ้า 10 นาทีแล้วยังไม่เปลี่ยน กดใหม่ได้' : out.status === 'running' ? 'ลงไปแล้วค่ะ' : 'ตัดสินไปแล้วค่ะ'}`,
        out.status === 'working' ? grokRetryButtons(setId) : []);
      return;
    }
    const r = out.r;
    // A failure keeps a retry button (and ❌), so a fixed bug or a raised cap needs only another press.
    await editStudioMessage(env, messageId, `${before}\n${r.ok ? '✅' : '❌'} **${r.ok ? 'ลงแล้ว' : 'ลงไม่สำเร็จ'}** — ${who} อนุมัติ · ${r.text}`, r.ok ? [] : grokRetryButtons(setId));
  })().catch((err) => console.error('grokad press', err)));
  return json({ type: 7, data: { content: `${before}
⏳ **กำลังสร้างแอด…** ${who} อนุมัติ ${at.slice(11, 16)} UTC · เสร็จแล้วข้อความนี้จะเปลี่ยนนะคะ (ถ้า 10 นาทีแล้วยังไม่เปลี่ยน กด 🔁 ได้)`.slice(0, 2000), components: grokRetryButtons(setId) } });
}

/** What Grok should make today, from the month's goal gap (grokLoop.brief) — the card at the top of /studio. */
/** `photoOnly`: tasks only for products with a catalog photo — the site's own image AI needs one (3 Dec 15:15: every
 * task left was E200, which has none, so no picture was made); the /studio card for people keeps every product. */
async function loadBrief(env: Env, opts: { photoOnly?: boolean } = {}) {
  const [goal, cfg, counts, fresh, products] = await Promise.all([
    loadGoal(env).catch(() => null), grokAds.loadStudioAds(env.DB),
    env.DB.prepare(`SELECT sum(status = 'running') running, sum(status = 'proposed') proposed, sum(status = 'done') done, sum(status = 'graduated') graduated FROM grok_ads`).first<{ running: number | null; proposed: number | null; done: number | null; graduated: number | null }>(),
    grokAds.freshImages(env.DB), studio.recommendedProducts(env.DB, opts.photoOnly ? 40 : 8).catch(() => []),
  ]);
  const { results: live } = await env.DB.prepare(`SELECT code, count(*) n FROM grok_ads WHERE status IN ('running', 'proposed', 'working') GROUP BY code`).all<{ code: string; n: number }>();
  const b = brief({
    needed_per_day: goal?.needed_per_day ?? null, avg_net: goal?.avg_net ?? null, mer: goal?.mer_7d ?? goal?.mer ?? null, gross_margin: goal?.gross_margin ?? null,
    running: await grokAds.testSlotsUsed(env.DB), max_active: cfg.max_active, waiting_images: fresh.length, proposed: counts?.proposed ?? 0,
    finished: (counts?.done ?? 0) + (counts?.graduated ?? 0), graduated: counts?.graduated ?? 0,
    made_today: await imageAi.usedToday(env.DB).catch(() => 0),
  });
  const lc = (x: string) => x.toLowerCase();
  // Products in order of what the shop spends on them now; fewest tests in hand first, so no product gets all the posts.
  const rows = products.map((p) => ({ code: p.code, name: p.name, spend: p.spend, promo: p.promo ?? '', waiting: fresh.filter((f) => lc(f.code) === lc(p.code)).length, testing: live.find((l) => lc(l.code) === lc(p.code))?.n ?? 0 }))
    .sort((x, y) => (x.waiting + x.testing) - (y.waiting + y.testing) || y.spend - x.spend);
  // What each picture should test (worker/grokTasks.ts): the winner + one change, or a new product.
  const be = await loadSettings(env.DB).then((st) => shopBreakeven(env.DB, st, new Date())).catch(() => null);
  const ti = await loadTaskInputs(env.DB, be).catch(() => ({ winners: [], tried: new Map<string, Set<string>>() }));
  // What the test ads really sold, per picture task and caption hook (worker/realLessons.ts): orders the task list too.
  const lessons = await loadLessons(env.DB, TASK_LABEL, studio.HOOKS, be).catch(() => null);
  const want = Math.max(0, (b as any).images_now ?? 0);
  const choice = await brain.loadBrainChoice(env.DB);
  let explore = brain.applyFocus(products, choice.focus, choice.avoid).map((p) => ({ code: p.code, promo: p.promo ?? '' }));
  let winners = ti.winners;
  if (opts.photoOnly) {
    const seen = new Map<string, Promise<boolean>>();
    const has = (c: string) => { const k = lc(c); if (!seen.has(k)) seen.set(k, studio.hasProductPhoto(env.DB, c).catch(() => false)); return seen.get(k)!; };
    const keep = async <T extends { code: string }>(l: T[]) => { const ok = await Promise.all(l.map((x) => has(x.code))); return l.filter((_, n) => ok[n]); };
    [explore, winners] = await Promise.all([keep(explore), keep(winners)]);
  }
  // The price on the picture: the promo typed on the web, else the catalog's selling price for one piece (8 Dec: with
  // no price the ad gate refused 301/3, 801/1 and 500/1 — rule 2 wants a price on every picture).
  const promos = new Map(products.map((p) => [lc(p.code), p.promo || (p.price_min ? `1 ตัว ${Math.round(p.price_min)}` : '')] as [string, string]).filter(([, v]) => v));
  let tasks = planTasks({ free: want, ...ti, winners, results: lessons?.images ?? [], explore, promos });
  // The site's own pictures never run dry (Benz 2026-12-08 "ละแก้เลย"): every product with a photo already tried in
  // every way → start the round again, as if nothing had been tried, so new pictures keep coming.
  // Round two skips what the AI drew in the last 7 days, and takes the products it drew longest ago first (8 Dec:
  // forgetting everything made it draw 801/3 "offer3" seven times in a row).
  if (opts.photoOnly && !tasks.length && want > 0) {
    const { results: recent } = await env.DB.prepare(`SELECT code, hook, max(created_at) AS at FROM creative_candidates WHERE created_by = 'ai' AND full IS NOT NULL AND created_at >= ? GROUP BY code, hook`)
      .bind(new Date(Date.now() - 7 * 86_400_000).toISOString()).all<{ code: string; hook: string; at: string }>();
    const tried = new Map<string, Set<string>>();
    for (const r of recent) (tried.get(lc(r.code)) ?? tried.set(lc(r.code), new Set()).get(lc(r.code))!).add(r.hook);
    const last = (code: string) => recent.filter((r) => lc(r.code) === lc(code)).reduce((m, r) => (r.at > m ? r.at : m), '');
    const oldestFirst = [...explore].sort((a, b) => last(a.code).localeCompare(last(b.code)));
    tasks = planTasks({ free: want, ...ti, tried, winners, results: lessons?.images ?? [], explore: oldestFirst, promos });
    if (!tasks.length) tasks = planTasks({ free: want, ...ti, tried: new Map(), winners: [], results: lessons?.images ?? [], explore: oldestFirst, promos });
    if (tasks.length) await audit(env.DB, 'ai', 'studio.image.ai.restart', 'creative_candidates', { tasks: tasks.length, why: 'งานภาพหมด เริ่มรอบใหม่จากสินค้าที่มีรูป' });
  }
  return { ...b, month: goal?.month ?? null, products: rows, tasks, lessons, task_labels: TASK_LABEL, variables: VARIABLES.map((v) => ({ key: v.key, label: v.label })), voice: await studio.customerVoice(env.DB).catch(() => '') };
}

/** Every hour (STUDIO_CRON): judge new images, make post sets, propose them in #studio-training, stop "(Grok)" ads past 14 days. */
async function studioCron(env: Env, limit = 2): Promise<void> {
  const cfg = await grokAds.loadStudioAds(env.DB);
  try {
    await studioAdSteps(env, cfg, limit);
  } finally {
    // Pictures last (Benz 2026-12-10): 4 pictures took the 17:15 run past what the Worker allows and the ad steps
    // never ran; now a run that dies while drawing has already made sets and launched ads, and new pictures become
    // ads in the next run.
    await studioImages(env);
  }
}

async function studioImages(env: Env): Promise<void> {
  // The site makes one picture itself for the first task of "งานวันนี้ของ Grok" (OpenAI; off without OPENAI_API_KEY).
  const ai = await imageAi.withOpenAiKey(env);
  if (ai.OPENAI_API_KEY) {
    // The site's own pictures look at the 40 products with the most ad spend, not the 8 the /studio card shows
    // (4–7 Dec: the 8 had used every task, the list came back empty, and no picture was made for four days unseen).
    await loadBrief(env, { photoOnly: true }).then(async (b) => {
      if (!b.tasks.length && b.images_now > 0) await audit(env.DB, 'ai', 'studio.image.ai.none', 'creative_candidates', { wanted: b.images_now, why: 'ไม่มีงานภาพ: สินค้าที่มีรูปถูกทำครบทุกแบบแล้ว' });
      return b;
    // Posts the team turned down in Discord come first (teamInbox.ts redoTasks).
    }).then(async (b) => {
      // Up to IMAGES_PER_RUN pictures an hour (Benz 2026-12-10: one an hour never reached the daily cap, so few new ads);
      // each next picture takes the next task. The daily cap and work hours are still checked inside autoImage.
      let tasks = [...(await redoTasks(env.DB)), ...b.tasks];
      for (let i = 0; i < IMAGES_PER_RUN && tasks.length; i++) {
        const one = await imageAi.autoImage(ai, tasks, {
          prompt: (code, styleId, task) => studio.learnedImagePrompt(env, code, styleId, task).then((r) => r.prompt),
          productName: (code) => studio.listProducts(env.DB, code, true).then((l) => l[0]?.name ?? ''),
          check: (id) => studio.checkImage(env, id),
        });
        if (!one) break;
        await audit(env.DB, 'ai', 'studio.image.ai.made', String(one.id), one);
        const at = tasks.findIndex((t) => t.code === one.code && t.key === one.key);
        tasks = at >= 0 ? tasks.slice(at + 1) : tasks.slice(1);
      }
      return null;
    }).catch(async (err) => { await audit(env.DB, 'ai', 'studio.image.ai.error', 'creative_candidates', { error: String(err?.message ?? err) }); return null; });
    // Same-day alarm (Benz 2026-12-08): by the 15:15 run not one picture today → tag Benz and Max now, not tomorrow.
    if ((new Date().getUTCHours() + 7) % 24 === 15 && (await imageAi.usedToday(env.DB).catch(() => 1)) === 0) {
      const last = await env.DB.prepare(`SELECT action, detail FROM audit WHERE action IN ('studio.image.ai.error', 'studio.image.ai.none') AND at >= ? ORDER BY at DESC LIMIT 1`)
        .bind(new Date(Date.now() - 8 * 3_600_000).toISOString()).first<{ action: string; detail: string }>().catch(() => null);
      let why = 'ไม่รู้สาเหตุ: ดูหน้าตั้งค่า › ภาพ AI';
      try { if (last) { const d = JSON.parse(last.detail); why = String(d.why ?? d.error ?? why).slice(0, 200); } } catch { /* keep */ }
      const posted = await postWatch(env, [`🖼 วันนี้ถึงบ่ายสามแล้วระบบยังไม่ได้ทำภาพเลยสักภาพ (ขั้นต่ำวันละ 5) — ${why}`]);
      await audit(env.DB, 'watchdog', 'watchdog.images', 'system', { posted, why });
    }
  }
}

async function studioAdSteps(env: Env, cfg: Awaited<ReturnType<typeof grokAds.loadStudioAds>>, limit: number): Promise<void> {
  await grokAds.aiJudgeImages(env, 3).catch((err) => console.error('image judge', err));
  const sets = await grokAds.autoSets(env, cfg.days, limit).catch(async (err) => { console.error('auto sets', err); await audit(env.DB, 'ai', 'studio.autosets.error', 'creative_sets', { error: String(err?.message ?? err) }); return []; });
  if (sets.length) await audit(env.DB, 'ai', 'studio.autosets', 'creative_sets', sets);
  await grokAds.proposeStep(env, cfg, limit).catch((err) => console.error('grok propose', err));
  await remindWaiting(env).catch((err) => console.error('grok remind', err));
  // The team's replies to the bot in Discord, in case no webhook delivery came (teamInbox.ts).
  await inboxStep(env as any, (system, content) => studio.askClaude(env, system, content, 800, 'low', 'inbox'), { stop: await teamStopFor(env) }).catch((err) => console.error('team inbox', err));
  await autoGrok(env).catch(async (err) => { await audit(env.DB, 'autopilot', 'grokad.auto.error', 'grok_ads', { error: String(err?.message ?? err) }); });
  // New "(Grok)" campaigns (ours and hand-made) into the "experiment" stage: the scale up / down rules take them from here.
  // Campaigns a rule (or a person) switched off free their test slot.
  const ents = await metaFor(env).listEntities().catch((err) => { console.error('entities', err); return null; });
  const stopped = ents ? await grokAds.syncStopped(env.DB, ents as any).catch((err) => { console.error('grok stopped', err); return []; }) : [];
  // Autopilot: a new campaign nobody staged goes into 'experiment' so the rules look after it (autopilot.ts).
  if (ents && (await autopilot.loadAutopilot(env.DB)).stage) {
    const fresh = await autopilot.stageNew(env.DB, ents as any).catch((err) => { console.error('auto stage', err); return []; });
    if (fresh.length) {
      await applyMoves(env.DB, fresh.map((c) => ({ ...c, from: null, to: 'experiment' })), new Date().toISOString());
      if (env.DISCORD_WEBHOOK_URL) await pushDiscord(`🤖 **ใส่กลุ่มทดลองให้แคมใหม่ (ออโต้)** ${fresh.map((c) => `"${c.name}"`).join(', ')} — กฎจะดูแลงบต่อ · ไม่อยากให้กฎแตะ ตั้ง "ไม่ใช้กฎ" ที่หน้ากฎ`.slice(0, 1900), env.DISCORD_WEBHOOK_URL).catch(() => false);
    }
  }
  if (stopped.length) await audit(env.DB, 'ai', 'grokad.stopped', 'grok_ads', { sets: stopped });
  const staged = await grokAds.stageGrok(env.DB).catch((err) => { console.error('grok stage', err); return []; });
  if (staged.length) await audit(env.DB, 'ai', 'grokad.staged', 'campaigns', staged);
  // Hand-made "Grok …" campaigns past their 14 days (adopted at 07:30 in studioImport): paused and reported.
  const extDue = (await env.DB.prepare(`SELECT count(*) n FROM grok_external WHERE status = 'running' AND ends_at <= ?1`).bind(new Date().toISOString()).first<{ n: number }>())?.n ?? 0;
  if (extDue) {
    const extStats = await metaFor(env).insights('campaign', 'last_14d').catch(() => null);
    for (const n of await grokAds.stopExternal(env.DB, metaFor(env) as unknown as grokAds.ExternalMeta, extStats as any).catch((err) => { console.error('grok external stop', err); return []; })) {
      await audit(env.DB, 'ai', 'grokad.external_done', n.id, { name: n.name, text: n.text });
      if (env.DISCORD_BOT_TOKEN) await postBot({ ...env, DISCORD_CHAT_CHANNEL_ID: env.DISCORD_STUDIO_CHANNEL_ID || env.DISCORD_CHAT_CHANNEL_ID }, { content: `🏁 แคม "${n.name}" (สร้างเองนอกระบบ) ครบ 14 วัน: ${n.text}` }).catch(() => null);
    }
  }
  const meta = metaFor(env) as unknown as grokAds.GrokMeta;
  const running = (await env.DB.prepare(`SELECT count(*) n, sum(ends_at <= ?1) due FROM grok_ads WHERE status = 'running'`).bind(new Date().toISOString()).first<{ n: number; due: number | null }>()) ?? { n: 0, due: 0 };
  if (!running.due && (!running.n || cfg.review === 'off')) return;
  const stats = await metaFor(env).insights('campaign', 'last_14d').catch(() => null);
  const notes = running.due ? await grokAds.stopExpired(env, meta, stats as any) : [];
  // The look at the ads still running (docs/creative.md "Full loop"): 'dry' only stores the verdict, 'on' acts.
  if (stats && cfg.review !== 'off') {
    const settings = await loadSettings(env.DB);
    const be = await shopBreakeven(env.DB, settings, new Date()).catch(() => null);
    const acted = await grokAds.reviewRunning(env, settings.kill_switch ? null : meta, stats as any, be, cfg.review,
      (id, name) => applyMoves(env.DB, [{ campaign_id: id, name, from: null, to: 'testing' }], new Date().toISOString()))
      .catch(async (err) => { console.error('grok review', err); await audit(env.DB, 'ai', 'grokad.review.error', 'grok_ads', { error: String(err?.message ?? err) }); return []; });
    notes.push(...acted);
  }
  for (const n of notes) {
    await audit(env.DB, 'ai', 'grokad.done', String(n.set_id), { text: n.text });
    if (env.DISCORD_BOT_TOKEN) await postBot({ ...env, DISCORD_CHAT_CHANNEL_ID: env.DISCORD_STUDIO_CHANNEL_ID || env.DISCORD_CHAT_CHANNEL_ID }, { content: `🏁 แอดทดสอบ (Grok) ${n.code} ชุด#${n.set_id}: ${n.text}` }).catch(() => null);
  }
}

/**
 * 07:30 daily: the posts running as ads, read from Meta (read only), so the room's "posts that really sell" and its
 * real-post pairs include the "(Grok)" ads' own results without anyone pressing ดึงโพสต์จากเพจ (Benz 2026-11-09).
 */
async function studioImport(env: Env): Promise<void> {
  const got = await metaFor(env).activeAdPosts();
  const r = { ...(await studio.importMetaPosts(env.DB, got.ads)), post_error: got.post_error };
  const pictures = await studio.fetchMissingPostPictures(env.DB).catch(() => 0);
  // Hand-made "Grok …" campaigns: the room looks after them too (14 days, then paused and reported).
  const gcfg = await grokAds.loadStudioAds(env.DB);
  const adopted = await grokAds.adoptExternal(env.DB, metaFor(env) as unknown as grokAds.ExternalMeta, gcfg.days).catch((err) => { console.error('adopt grok', err); return []; });
  if (adopted.length) await audit(env.DB, 'cron', 'grokad.adopted', 'campaigns', adopted);
  await grokAds.stageGrok(env.DB).catch(() => []);
  await studio.seedRealCaptions(env.DB).catch(() => 0);
  await studio.seedRealImages(env.DB).catch(() => 0);
  await audit(env.DB, 'cron', 'studio.meta_import', 'meta_posts', { ...r, pictures });
}

/** A playbook trial settles itself at 20 decided pairs (worker/playbookTrial.ts); the result goes to #studio-training. */
async function settleTrial(env: Env, user: string): Promise<trial.TrialResult | null> {
  const settled = await trial.checkTrial(env.DB);
  if (!settled) return null;
  await audit(env.DB, user, `studio.trial.${settled.result}`, String(settled.id), settled);
  // Posted in #studio-training (Benz 2026-11-09); #meta-chat only if that var is missing.
  if (env.DISCORD_BOT_TOKEN) await postBot({ ...env, DISCORD_CHAT_CHANNEL_ID: env.DISCORD_STUDIO_CHANNEL_ID || env.DISCORD_CHAT_CHANNEL_ID }, { content: trial.trialMessage(settled, 'https://pkjeans-ads.ads-web.workers.dev') }).catch(() => null);
  return settled;
}

/** Every 3 h: write and judge a running trial's captions (≤ 10 Claude calls), so it finishes with nobody on the site. */
async function trialCron(env: Env): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const r = await trial.trialStep(env, 'ai');
    if (r.made || r.judged) await audit(env.DB, 'ai', 'studio.trial.step', r.made?.code ?? 'judge', { ...r.made, judged: r.judged, ...r.tokens });
    if (r.judged && (await settleTrial(env, 'ai'))) return;
    if (r.done) return;
  }
}

const RULES_CRON = '0 13 * * *';
/** Morning rule run: every 10 min 08:00–13:50 Bangkok, morningRun.ts decides (08:00 sharp, or when Page365's file is in / 13:00). */
const MORNING_CRON = '*/10 1-6 * * *';
const COSTS_CRON = '30 0 * * *';
/** 10:00 Bangkok: remind the uploaders if yesterday's Page365 file is still missing. */
const REMIND_CRON = '0 3 * * *';
// Order-note sweep + webhook check every 3 hours (autoFill.ts cronSweep, Benz 15 Oct).
const SWEEP_CRON = '15 */3 * * *';
/** Studio (ห้องฝึก) every hour at :15: judge new images, make sets, propose in #studio-training (Benz 2026-11-13, was every 3 h with the sweep). */
const STUDIO_CRON = '15 * * * *';
/** A second studio run at :45, pictures and test ads only (Benz 2026-12-10: open more ads, now). */
const STUDIO2_CRON = '45 * * * *';
const DASHBOARD_WINDOWS: Window[] = ['today', 'yesterday', 'last_3d', 'last_7d', 'last_14d', 'last_30d'];

function metaFor(env: Env): MetaLike {
  if (env.DEV_MOCK_META === 'true') return new MockMeta(env.DB);
  if (!env.META_ACCESS_TOKEN) throw new BadRequest('ยังไม่ได้ตั้ง META_ACCESS_TOKEN (npx wrangler secret put META_ACCESS_TOKEN)');
  return new MetaClient(env.META_ACCESS_TOKEN, env.META_AD_ACCOUNT_ID, env.META_API_VERSION);
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    // Meta's webhook comes from outside Cloudflare Access (bypassed for /webhook/* there); it is signed instead.
    // น้องอูนิ's picture: Discord fetches it for every webhook post, so it sits on the path Access lets through.
    if (url.pathname === '/webhook/uni.jpg' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/uni.jpg', url)));
    if (url.pathname === '/webhook/privacy') return new Response(PRIVACY_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    if (url.pathname === '/webhook/discord' && req.method === 'POST') return discordInteraction(req, env, ctx);
    // อูนิ closes a bill case (worker/caseDone.ts): same Authorization value we send it cases with.
    if (url.pathname === '/webhook/uni/case-done' && req.method === 'POST') {
      if (!keyMatches(req.headers.get('Authorization'), env.UNI_CASE_WEBHOOK_KEY)) return json({ error: 'unauthorized' }, 401);
      const c = readClose(await req.json().catch(() => null), 'อูนิ');
      if ('error' in c) return json(c, 400);
      return json(await closeBillCase(env.DB, c, (t: string) => postOrderChannel(env, () => t)));
    }
    // The idea routine pings this when it's done (no auth: it only re-reads GitHub, same as the 3-hourly sweep).
    if (url.pathname === '/webhook/idea-check' && req.method === 'POST') return json({ found: await checkBuilds(env).catch(() => 0) });
    // Meta's data deletion callback (worker/dataDeletion.ts): signed with the app secret, answered with a status URL.
    if (url.pathname === '/webhook/meta/deletion' && req.method === 'POST') return handleDeletionCallback(req, env.DB, env.META_APP_SECRET, url.origin);
    if (url.pathname === '/webhook/deletion') return deletionStatusPage(env.DB, url.searchParams.get('code') ?? '');
    if (url.pathname === '/webhook/meta') {
      if (req.method === 'GET') return verifyChallenge(url, env);
      if (req.method === 'POST') return receiveWebhook(req, env, ctx);
      return new Response('method not allowed', { status: 405 });
    }
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });

    const user = await authenticate(req, env).catch(() => null);
    if (!user) return json({ error: 'ต้องล็อกอินผ่าน Cloudflare Access' }, 401);
    // Access cookies ride along on cross-site requests; only accept writes that come from this site.
    if (req.method !== 'GET') {
      const origin = req.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ error: 'cross-origin request refused' }, 403);
    }
    // What this person may change: owners from the var, then the users table, then the old cost-editor list.
    const [users, settings] = await Promise.all([roleMap(env.DB).catch(() => new Map()), loadSettings(env.DB).catch(() => ({ cost_editors: [] as string[] }))]);
    const role = roleOf(user, ownerEmails(env), users, settings.cost_editors);
    if (user.startsWith('service:') && req.method !== 'GET') return json({ error: 'service token: read only' }, 403);
    if (!canWrite(role, req.method, url.pathname)) {
      return json({ error: role === 'viewer' ? 'บัญชีนี้ดูได้อย่างเดียว — ให้เจ้าของเพิ่มสิทธิ์ในหน้า ผู้ใช้' : role === 'costs' ? 'บัญชีนี้แก้ได้เฉพาะต้นทุน — ให้เจ้าของเพิ่มสิทธิ์ในหน้า ผู้ใช้' : 'เฉพาะเจ้าของเท่านั้นที่จัดการผู้ใช้ได้' }, 403);
    }

    try {
      return await route(req, env, url, user, role, ctx);
    } catch (err: any) {
      if (err instanceof BadRequest) return json({ error: err.message }, 400);
      console.error(err);
      return json({ error: friendlyD1Error(err) }, 500);
    }
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === COSTS_CRON) {
      ctx.waitUntil(studioImport(env).catch((err) => console.error('studio import', err)));
      ctx.waitUntil(purgeChats(env.DB).then(() => sendChatReport(env, 'yesterday')).then(() => (aiEnabled(env) ? sendChatInsights(env, 'yesterday') : null)).catch((err) => console.error('chat report', err)));
      ctx.waitUntil(loadSettings(env.DB).then((s) => Promise.all([
        s.sheet_id ? syncCosts(env.DB, s) : [],
        s.ads_cost_sheet_id ? syncCampaignCosts(env.DB, s) : null,
        // Hourly purchases: refresh the last 3 days (late tags) and fill a few missing older days.
        Promise.resolve().then(() => syncConversionHours(env.DB, metaFor(env))).catch(() => null),
      ])
        // Page365 bill cards Meta counted as sales (billCards.ts; only when switched on), before orders are re-credited.
        .then(() => applyCardCorrections(env.DB, [bkkDate(1), bkkDate(2), bkkDate(3)], 'auto').catch((err) => console.error('card correction', err)))
        .then(() => recreditDates(env.DB, [bkkDate(1), bkkDate(2), bkkDate(3)]).catch(() => null))
        .then(() => dailyDigest(env).catch((err) => console.error('digest', err)))));
    } else if (event.cron === SWEEP_CRON) {
      ctx.waitUntil(cronSweep(env).catch((err) => console.error('cron sweep', err)));
      ctx.waitUntil(autoDup(env).catch((err) => console.error('auto dup', err)));
      ctx.waitUntil(syncTitles(env).catch((err) => console.error('request titles', err)));
      ctx.waitUntil(checkBuilds(env).catch((err) => console.error('request builds', err)));
    } else if (event.cron === STUDIO_CRON) {
      ctx.waitUntil(stockPushTick(env, true).catch((err) => console.error('stock push', err)));
      // A playbook trial nobody opened the training room for still gets its captions, one Claude call per hour.
      if (env.ANTHROPIC_API_KEY) ctx.waitUntil(trialCron(env).catch((err) => console.error('trial step', err)).then(() => studioCron(env, 6)).catch((err) => console.error('studio cron', err)));
    } else if (event.cron === STUDIO2_CRON) {
      if (env.ANTHROPIC_API_KEY) ctx.waitUntil(studioCron(env, 6).catch((err) => console.error('studio cron 2', err)));
    } else if (event.cron === REMIND_CRON) {
      ctx.waitUntil(uploadReminder(env).catch((err) => console.error('reminder', err)));
      ctx.waitUntil(kbReminder(env).catch((err) => console.error('kb reminder', err)));
      ctx.waitUntil(watchdog(env).catch((err) => console.error('watchdog', err)));
    } else if (event.cron === MORNING_CRON) {
      ctx.waitUntil((async () => {
        // Yesterday's Page365 orders fetched by the system (p365Fetch.ts, switch off by default): one step per tick.
        if (await morningFetch(env, ctx).catch((err) => { console.error('p365 fetch', err); return false; })) return;
        const now = new Date();
        const [s, done, fileIn] = await Promise.all([loadSettings(env.DB), morningDone(env.DB, now), yesterdayFileIn(env.DB, now)]);
        const next = morningDecision({ wait: s.guardrails.morning_wait === true, now, done, fileIn });
        if (next.run) await rulesRun(env, true, next.trigger);
        // Bills filled in after their day was read (lateBills.ts, switch off by default): after the rule run, never before it.
        else if (await lateTick(env).catch((err) => { console.error('late bills', err); return false; })) return;
        else await autoDup(env).catch((err) => console.error('auto dup', err));
      })().catch((err) => console.error('morning run', err)));
    } else if (event.cron === RULES_CRON) {
      ctx.waitUntil(rulesRun(env, false, 'schedule'));
    }
  },
} satisfies ExportedHandler<Env>;

/** One scheduled rule run plus what follows it: morning (Mon cap check, Mon/Thu post ideas and Business AI fixes) or 20:00 (goal pace). */
async function rulesRun(env: Env, morning: boolean, trigger: string): Promise<void> {
  let meta: MetaLike;
  try {
    meta = metaFor(env);
  } catch (err: any) {
    // Surface setup problems (e.g. missing token) in the dashboard's history instead of only in Cloudflare logs.
    const run_at = new Date().toISOString();
    await insertRun(env.DB, { run_at, trigger, dry_run: true, summary: `ผิดพลาด: ${err.message}`, report: { run_at, dry_run: true, entities_evaluated: 0, decisions: [], totals: { daily_budget_before: 0, daily_budget_after: 0 }, errors: [err.message], notes: [] } });
    return;
  }
  const day = new Date(Date.now() + 7 * 3_600_000).getUTCDay();
  await runAutomation(env, meta, { trigger })
    // Monday morning: ask whether the shop-wide daily cap may grow (goal.ts).
    .then(() => (morning && day === 1 ? scaleCheck(env).catch((err) => console.error('scale', err)) : null))
    // Monday: the central brain reads the week and adjusts within its bounds (brain.ts).
    .then(() => (morning && day === 1 && aiEnabled(env) ? runBrain(env, 'schedule').catch((err) => console.error('brain', err)) : null))
    // Monday and Thursday morning: อูนิ's new-post ideas for Max (postIdeas.ts).
    .then(() => (morning && (day === 1 || day === 4) ? sendPostIdeas(env).catch((err) => console.error('ideas', err)) : null))
    // Monday and Thursday: อูนิ's fixes for Meta's Business AI, each with approve / reject buttons (botKb.ts).
    .then(() => (morning && (day === 1 || day === 4) && aiEnabled(env) ? kbRound(env, 'fix').catch((err) => console.error('kb', err)) : null))
    // 20:00: how today is doing against the goal's daily pace.
    .then(() => (!morning ? eveningPace(env).catch((err) => console.error('pace', err)) : null))
    // 20:00, after the run: what changed in the ads today, for Max (adsDigest.ts).
    .then(() => (!morning ? postAdsDigest(env).catch((err) => console.error('ads digest', err)) : null))
    .catch((err) => console.error('rules run', err));
}

async function route(req: Request, env: Env, url: URL, user: string, role: Role, ctx: ExecutionContext): Promise<Response> {
  const path = url.pathname.replace(/\/$/, '');
  const method = req.method;
  const body = async () => (await req.json().catch(() => { throw new BadRequest('ข้อมูลไม่ใช่ JSON'); })) as any;
  let m: RegExpMatchArray | null;

  if (method === 'GET' && path === '/api/me') return json({ email: user, role, mock: env.DEV_MOCK_META === 'true' });
  // Read-only SQL for looking into production (the Access service token, or an owner): one SELECT, ≤ 500 rows.
  if (method === 'GET' && path === '/api/debug/sql') {
    if (!user.startsWith('service:') && role !== 'owner') return json({ error: 'owner or service token only' }, 403);
    return json(await readOnlyQuery(env.DB, url.searchParams.get('q') ?? ''));
  }

  // ---- users (owners only for writes; roles.ts enforces it) ----
  if (path === '/api/users' && method === 'GET') {
    const [users, settings] = await Promise.all([loadUsers(env.DB), loadSettings(env.DB)]);
    const owners = ownerEmails(env);
    const everyone = [...new Set([...owners, ...users.map((u) => u.email)])];
    const access = role === 'owner' ? await accessStatus(env, everyone) : null;
    return json({ users, owners, legacy_cost_editors: settings.cost_editors.filter((e) => !users.some((u) => u.email === e)), access, me: user });
  }
  if (path === '/api/users' && method === 'POST') {
    const input = await body();
    let email: string, r: Role;
    try { email = normaliseEmail(input?.email); r = parseRole(input?.role); } catch (e: any) { throw new BadRequest(e.message); }
    if (ownerEmails(env).includes(email)) throw new BadRequest('อีเมลนี้เป็นเจ้าของอยู่แล้ว (ตั้งไว้ใน OWNER_EMAILS)');
    await saveUser(env.DB, { email, role: r, note: String(input?.note ?? '') }, user);
    await audit(env.DB, user, 'user.save', email, { role: r });
    const sync = await syncIfConfigured(env, user);
    return json({ ok: true, sync });
  }
  if ((m = path.match(/^\/api\/users\/([^/]+)$/)) && (method === 'PUT' || method === 'DELETE')) {
    let email: string;
    try { email = normaliseEmail(decodeURIComponent(m[1])); } catch (e: any) { throw new BadRequest(e.message); }
    if (ownerEmails(env).includes(email)) throw new BadRequest('เจ้าของที่ตั้งไว้ใน OWNER_EMAILS แก้จากหน้านี้ไม่ได้');
    if (method === 'DELETE') {
      if (email === user) throw new BadRequest('ลบบัญชีตัวเองไม่ได้');
      if (!(await deleteUser(env.DB, email))) return json({ error: 'ไม่พบผู้ใช้' }, 404);
      await audit(env.DB, user, 'user.delete', email, {});
    } else {
      const input = await body();
      let r: Role;
      try { r = parseRole(input?.role); } catch (e: any) { throw new BadRequest(e.message); }
      if (email === user && r !== 'owner') throw new BadRequest('ลดสิทธิ์ตัวเองไม่ได้');
      const existing = (await loadUsers(env.DB)).find((u) => u.email === email);
      await saveUser(env.DB, { email, role: r, note: String(input?.note ?? existing?.note ?? '') }, user);
      await audit(env.DB, user, 'user.save', email, { role: r });
    }
    const sync = await syncIfConfigured(env, user);
    return json({ ok: true, sync });
  }
  if (path === '/api/users/access-sync' && method === 'POST') {
    const users = await loadUsers(env.DB);
    const r = await syncAccess(env, [...ownerEmails(env), ...users.map((u) => u.email)]).catch((e) => { throw new BadRequest(e.message); });
    await audit(env.DB, user, 'users.access-sync', 'cloudflare', r);
    return json(r);
  }

  if (method === 'GET' && path === '/api/overview') {
    const w = url.searchParams.get('window') as Window;
    return json(await overview(env, parseView(w), url.searchParams.get('fresh') === '1'));
  }

  // ---- sections ----
  if (method === 'POST' && path === '/api/sections') {
    const input = await body();
    const sections = await loadSections(env.DB);
    const id = `s${Date.now().toString(36)}`;
    const s = validateSection(id, input, Math.max(0, ...sections.filter((x) => x.id !== DEFAULT_SECTION_ID).map((x) => x.sort + 1)));
    await saveSection(env.DB, s);
    await audit(env.DB, user, 'section.create', id, s);
    return json(s);
  }
  if ((m = path.match(/^\/api\/sections\/([\w-]+)$/))) {
    const id = m[1];
    const existing = (await loadSections(env.DB)).find((s) => s.id === id);
    if (!existing) return json({ error: 'ไม่พบ section' }, 404);
    if (method === 'PUT') {
      const s = validateSection(id, await body(), existing.sort);
      await saveSection(env.DB, s);
      await audit(env.DB, user, 'section.update', id, { before: existing, after: s });
      return json(s);
    }
    if (method === 'DELETE') {
      if (id === DEFAULT_SECTION_ID) throw new BadRequest('ลบกลุ่มหลักไม่ได้');
      await deleteSection(env.DB, id);
      await audit(env.DB, user, 'section.delete', id, existing);
      return json({ ok: true });
    }
  }

  // ---- stages (fixed four; rules and names editable) ----
  if (method === 'PUT' && (m = path.match(/^\/api\/stages\/([\w-]+)$/))) {
    const stages = await loadStages(env.DB);
    const existing = stages.find((s) => s.id === m![1]);
    if (!existing) return json({ error: 'ไม่พบกลุ่ม' }, 404);
    const s = validateStage(existing, await body(), stages.map((x) => x.id));
    await saveStage(env.DB, s);
    await audit(env.DB, user, 'stage.update', s.id, { before: existing, after: s });
    return json(s);
  }

  // ---- per-campaign settings: stage, product line, rule mode ----
  if (method === 'PUT' && (m = path.match(/^\/api\/campaigns\/(\d+)$/))) {
    const input = await body();
    const [stages, previous] = await Promise.all([loadStages(env.DB), loadCampaignSettings(env.DB).then((all) => all.get(m![1]))]);
    const c = validateCampaignSetting(m[1], input, stages.map((s) => s.id), previous);
    if (c.section_id && !(await loadSections(env.DB)).some((s) => s.id === c.section_id)) throw new BadRequest('ไม่พบกลุ่มสินค้า');
    await saveCampaignSetting(env.DB, c);
    const stageChanged = (previous?.stage_id ?? null) !== c.stage_id;
    await audit(env.DB, user, stageChanged ? 'campaign.stage' : 'campaign.settings', c.campaign_id, stageChanged
      ? { name: input?.name, from: previous?.stage_id ?? null, to: c.stage_id }
      : { name: input?.name, before: previous ?? null, after: c });
    return json(c);
  }

  // ---- manual controls on Meta (real changes, even when automation is in dry-run) ----
  if (method === 'POST' && (m = path.match(/^\/api\/entities\/(\d+)\/(status|budget)$/))) {
    const [, id, what] = m;
    const input = await body();
    const meta = metaFor(env);
    if (what === 'status') {
      if (input?.status !== 'ACTIVE' && input?.status !== 'PAUSED') throw new BadRequest('status ต้องเป็น ACTIVE หรือ PAUSED');
      await meta.setStatus(id, input.status);
      await patchCachedEntity(env.DB, id, { status: input.status });
      await audit(env.DB, user, 'meta.status', id, { status: input.status, name: input.name });
      return json({ ok: true });
    }
    const { guardrails } = await loadSettings(env.DB);
    const amount = Number(input?.amount);
    if (!Number.isFinite(amount) || amount < guardrails.min_daily_budget || amount > guardrails.max_daily_budget) {
      throw new BadRequest(`งบต่อวันต้องอยู่ระหว่าง ${guardrails.min_daily_budget}–${guardrails.max_daily_budget} บาท (ปรับได้ที่หน้าตั้งค่า)`);
    }
    await meta.setDailyBudget(id, Math.round(amount));
    await patchCachedEntity(env.DB, id, { daily_budget: Math.round(amount) });
    await insertBudgetChanges(env.DB, [{ entity_id: id, name: String(input.name ?? ''), from: input.from ?? null, to: Math.round(amount) }], 'dashboard');
    await audit(env.DB, user, 'meta.budget', id, { from: input.from ?? null, to: Math.round(amount), name: input.name });
    return json({ ok: true });
  }

  // ---- bulk (several campaigns at once) ----
  if (method === 'POST' && path === '/api/bulk/stage') {
    const input = await body();
    const items = bulkItems(input?.items);
    const [stages, all] = await Promise.all([loadStages(env.DB), loadCampaignSettings(env.DB)]);
    const next = items.map(({ id }) => {
      const prev = all.get(id);
      // Keep product pin and rule mode; only the stage changes.
      return validateCampaignSetting(id, { ...prev, stage_id: input?.stage_id ?? null }, stages.map((s) => s.id), prev);
    });
    await saveCampaignSettings(env.DB, next);
    const changed = items.filter(({ id }) => (all.get(id)?.stage_id ?? null) !== (input?.stage_id ?? null));
    await auditMany(env.DB, user, 'campaign.stage', changed.map(({ id, name }) => ({ target: id, detail: { name, from: all.get(id)?.stage_id ?? null, to: input?.stage_id ?? null } })));
    return json({ ok: true, changed: changed.length });
  }
  if (method === 'POST' && path === '/api/bulk/budget') {
    // One Meta call per campaign, in order; stops at the first Meta error so a problem isn't repeated 25 times.
    const input = await body();
    const items = bulkItems(input?.items);
    const pct = Number(input?.pct);
    if (!Number.isFinite(pct) || pct === 0 || Math.abs(pct) > 100) throw new BadRequest('เปอร์เซ็นต์ต้องอยู่ระหว่าง −100 ถึง 100 และไม่เป็น 0');
    const [{ meta, data }, { guardrails }] = await Promise.all([metaData(env), loadSettings(env.DB)]);
    const byId = new Map(data.entities.map((e) => [e.id, e]));
    const results: { id: string; name: string; from: number | null; to?: number; ok: boolean; message?: string }[] = [];
    let stopped = false;
    for (const { id, name } of items) {
      const e = byId.get(id);
      const from = e?.daily_budget ?? null;
      if (stopped) { results.push({ id, name, from, ok: false, message: 'ไม่ได้ทำ (หยุดหลังข้อผิดพลาดก่อนหน้า)' }); continue; }
      if (from === null) { results.push({ id, name, from, ok: false, message: 'งบอยู่ที่ชุดโฆษณา (ABO) — ปรับในหน้ารายละเอียด' }); continue; }
      const to = Math.round(Math.min(guardrails.max_daily_budget, Math.max(guardrails.min_daily_budget, from * (1 + pct / 100))));
      if (to === from) { results.push({ id, name, from, to, ok: false, message: 'ติดขอบเขตงบต่ำสุด/สูงสุด' }); continue; }
      try {
        await meta.setDailyBudget(id, to);
        await patchCachedEntity(env.DB, id, { daily_budget: to });
        await insertBudgetChanges(env.DB, [{ entity_id: id, name, from, to }], 'dashboard');
        results.push({ id, name, from, to, ok: true });
      } catch (err: any) {
        stopped = true;
        results.push({ id, name, from, to, ok: false, message: friendlyMetaError(err) });
      }
    }
    await auditMany(env.DB, user, 'meta.budget', results.filter((r) => r.ok).map((r) => ({ target: r.id, detail: { name: r.name, from: r.from, to: r.to, bulk_pct: pct } })));
    return json({ results });
  }

  // ---- real daily totals from the order system (typed in) ----
  if (path === '/api/actual-sales' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM actual_sales ORDER BY date DESC LIMIT 120').all();
    return json(results);
  }
  if ((m = path.match(/^\/api\/actual-sales\/(\d{4}-\d{2}-\d{2})$/)) && method === 'PUT') {
    const date = m[1];
    if (Number.isNaN(Date.parse(date))) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const input = await body();
    const n = (v: unknown, what: string, int: boolean) => {
      if (v === null || v === undefined || v === '') return null;
      const x = Number(v);
      if (!Number.isFinite(x) || x < 0 || (int && !Number.isInteger(x))) throw new BadRequest(`${what}ไม่ถูกต้อง`);
      return x;
    };
    const row = { orders: n(input?.orders, 'จำนวนออเดอร์', true), pieces: n(input?.pieces, 'จำนวนชิ้น', true), revenue: n(input?.revenue, 'ยอดเงิน', false) };
    if (row.orders === null && row.pieces === null && row.revenue === null) {
      await env.DB.prepare('DELETE FROM actual_sales WHERE date = ?').bind(date).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO actual_sales (date, orders, pieces, revenue, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET orders = excluded.orders, pieces = excluded.pieces, revenue = excluded.revenue,
           note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(date, row.orders, row.pieces, row.revenue, String(input?.note ?? '').slice(0, 300), user, new Date().toISOString()).run();
    }
    await audit(env.DB, user, 'actual-sales.save', date, row);
    return json({ ok: true });
  }

  // ---- stored hourly purchases (order-by-order costing) ----
  if (path === '/api/conversion-hours' && method === 'GET') {
    const dates = Array.from({ length: 30 }, (_, i) => bkkDate(i + 1));
    const { results } = await env.DB.prepare('SELECT date FROM conversion_days WHERE date IN (SELECT value FROM json_each(?))').bind(JSON.stringify(dates)).all<{ date: string }>();
    return json({ stored: results.length, of: dates.length, dates: results.map((r) => r.date).sort() });
  }
  if (path === '/api/conversion-hours/sync' && method === 'POST') {
    const r = await syncConversionHours(env.DB, metaFor(env), { recent: 1, backfill: 6 });
    await audit(env.DB, user, 'conversion-hours.sync', 'meta', r);
    if (r.errors.length && !r.fetched.length) throw new BadRequest(friendlyMetaError({ message: r.errors[0] }));
    return json(r);
  }

  // ---- Page365 orders (daily export uploaded from the dashboard) ----
  if (path === '/api/p365/upload' && method === 'POST') {
    const input = await body();
    // name_hash is only taken from the system's own fetch; a browser sends the profile name (hashed here).
    const list: UploadedOrder[] = Array.isArray(input?.orders) ? input.orders.map(({ name_hash: _h, page: _p, opener: _o, ...o }: UploadedOrder & { page?: unknown; opener?: unknown }) => o) : [];
    if (!list.length) throw new BadRequest('ไม่พบออเดอร์ในไฟล์');
    if (list.length > 5000) throw new BadRequest('ไฟล์ใหญ่เกินไป (เกิน 5,000 ออเดอร์)');
    try { return json(await ingestOrders(env, ctx, list, user)); } catch (err: any) { if (err instanceof IngestError) throw new BadRequest(err.message); throw err; }
  }
  // PK stock held when a Page365 bill opens (stockPush.ts): mode (owner), log, one step now.
  if (path === '/api/stock-push' && method === 'GET') {
    const [state, log] = await Promise.all([loadPushState(env.DB), loadPushLog(env.DB, 60)]);
    return json({ ...state, log });
  }
  if (path === '/api/stock-push' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const mode = String((await body())?.mode ?? '') as PushMode;
    if (!['off', 'dry', 'live'].includes(mode)) throw new BadRequest('mode: off / dry / live');
    if (mode !== 'off' && !env.P365_COOKIE) throw new BadRequest('ยังไม่ได้ตั้ง P365_COOKIE');
    const s = await savePushState(env.DB, mode, user);
    await audit(env.DB, user, 'stock.push', mode, {});
    return json(s);
  }
  if (path === '/api/stock-push/run' && method === 'POST') return json(await stockPushTick(env, true));
  // Page365 orders fetched by the system (p365Fetch.ts): switch (owner), status, and a dry run step against the uploaded file.
  if (path === '/api/p365/fetch' && method === 'GET') {
    const [on, live, dry] = await Promise.all([fetchOn(env.DB), loadJob(env.DB, LIVE_KEY), loadJob(env.DB, DRY_KEY)]);
    return json({ on, live: live && jobView(live), dry: dry && jobView(dry) });
  }
  if (path === '/api/p365/fetch' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    await setFetchOn(env.DB, on);
    await audit(env.DB, user, 'p365.fetch', on ? 'on' : 'off', {});
    return json({ on });
  }
  if (path === '/api/p365/fetch/dry' && method === 'POST') {
    const input = await body();
    const date = String(input?.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= bkkDate(0)) throw new BadRequest('เลือกวันที่ผ่านมาแล้ว');
    let job = await loadJob(env.DB, DRY_KEY);
    if (!job || job.date !== date || input?.restart === true) job = newJob(date, true);
    if (job.phase !== 'done') job = await fetchStep(env, ctx, job);
    await saveJob(env.DB, DRY_KEY, job);
    return json(jobView(job));
  }
  // Bills filled in after their day was read (lateBills.ts): switch and saving = owner; without `save` it is a dry run. One step per call.
  if (path === '/api/p365/late' && method === 'GET') {
    const [on, live, dry] = await Promise.all([lateOn(env.DB), loadJob(env.DB, LATE_LIVE), loadJob(env.DB, LATE_DRY)]);
    return json({ on, live: live && jobView(live), dry: dry && jobView(dry) });
  }
  if (path === '/api/p365/late' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    await env.DB.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(LATE_SWITCH, on ? 'on' : 'off').run();
    await audit(env.DB, user, 'p365.late', on ? 'on' : 'off', {});
    return json({ on });
  }
  if (path === '/api/p365/late' && method === 'POST') {
    const input = await body();
    const save = input?.save === true;
    if (save && role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const from = String(input?.from ?? bkkDate(LATE_DAYS)), to = String(input?.to ?? bkkDate(1));
    if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) || from > to || to >= bkkDate(0) || (Date.parse(to) - Date.parse(from)) / 86_400_000 >= LATE_MAX_DAYS) throw new BadRequest(`เลือกวันที่ผ่านมาแล้ว ไม่เกิน ${LATE_MAX_DAYS} วัน`);
    const key = save ? LATE_LIVE : LATE_DRY;
    let job = (await loadJob(env.DB, key)) as LateJob | null;
    if (!job || job.from !== from || job.to !== to || input?.restart === true) job = newLateJob(from, to, await autoDays(env.DB, from, to), !save);
    if (job.phase !== 'done') job = await lateRun(env, job, user);
    await saveJob(env.DB, key, job);
    return json(jobView(job));
  }
  // What our ทุน would change to from Page365's costs (p365Costs.ts); POST applies it now (the upload also does).
  if (path === '/api/p365/costs' && (method === 'GET' || method === 'POST')) {
    return json(await syncP365Costs(env.DB, user, { apply: method === 'POST' }));
  }
  if (path === '/api/p365' && method === 'GET') {
    const w = url.searchParams.get('window') as Window;
    const dates = [...windowDates((['last_7d', 'last_14d', 'last_30d'] as Window[]).includes(w) ? w : 'last_14d'), bkkDate(0)];
    const [uploads, orders] = await Promise.all([loadUploads(env.DB, dates), loadOrders(env.DB, dates)]);
    return json({ uploads: [...uploads.entries()].map(([date, u]) => {
      const os = orders.filter((o) => o.date === date);
      const c = { customer: 0, exact: 0, approx: 0, none: 0 };
      for (const o of os) c[o.match]++;
      return { date, ...u, credits: c, revenue: os.reduce((n, o) => n + o.total, 0), units: os.reduce((n, o) => n + o.units, 0) };
    }).sort((a, b) => b.date.localeCompare(a.date)) });
  }
  // Two Facebook pages in one Page365 shop (pageSplit.ts): switch (owner), bills to sort, a person's choice, reading what is missing.
  if (path === '/api/page-split' && method === 'GET') {
    const { from, to } = parseRange(url.searchParams.get('from'), url.searchParams.get('to'));
    const [split, bills] = await Promise.all([loadSplit(env.DB), pageBills(env.DB, from, to, AUTO_BY)]);
    return json({ ...split, bills });
  }
  if (path === '/api/page-split' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    if (on) await recordKnownMain(env.DB, AUTO_BY);
    const split = await setSplit(env.DB, on);
    await audit(env.DB, user, 'page.split', on ? 'on' : 'off', {});
    // The days to credit again (POST /api/page-split/recredit, one at a time: crediting is heavy on the free plan's CPU).
    const { results } = await env.DB.prepare('SELECT date FROM p365_uploads WHERE date >= ? ORDER BY date').bind(split.since).all<{ date: string }>();
    return json({ ...split, dates: results.map((r) => r.date) });
  }
  if (path === '/api/page-split/recredit' && method === 'POST') {
    const date = String((await body())?.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const credits = await refreshP365Day(env, date);
    await audit(env.DB, user, 'p365.recredit', date, credits);
    return json({ date, credits });
  }
  // Page two's campaigns for the overview's เพจสอง / รวม boards: read only, counted from the day the pages were split.
  if (path === '/api/page-two' && method === 'GET') {
    const split = await loadSplit(env.DB);
    const dates = windowDates(parseView(url.searchParams.get('window')));
    const from = dates[0] < split.since ? split.since : dates[0], to = dates[dates.length - 1];
    const r = split.on ? await secondCampaigns(env, from, to) : { rows: null, error: null };
    return json({ ...split, from, to, campaigns: r.rows, error: r.error });
  }
  // Page two's sign (P2 / STM) on bills already in the books, one list page per call; saves only with {apply: true}.
  if (path === '/api/page-split/signs' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = await body();
    const page = Math.max(1, Math.min(200, Math.floor(Number(input?.page) || 1)));
    const r = await signStep(env.DB, (p) => p365Call(env, p), page, { apply: input?.apply === true });
    if (r.saved) await audit(env.DB, user, 'page.signs', r.hits.map((h) => h.order_no).join(','), { saved: r.saved });
    return json(r);
  }
  if (path === '/api/page-split/fill' && method === 'POST') return json(await fillStep(env));
  // December bills stored without items (fillItems.ts): shows what it would fill; saves only with {apply: true}.
  if (path === '/api/p365/fill-items' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = await body();
    const apply = input?.apply === true;
    const r = await fillItems(env.DB, (p) => p365Call(env, p), { apply, after: String(input?.after ?? '') });
    if (r.saved) await audit(env.DB, user, 'p365.fill_items', r.bills.filter((b) => !b.why).map((b) => b.order_no).join(','), { saved: r.saved });
    return json(r);
  }
  // One bill whose amount changed in Page365 after its day was read (refreshBill.ts): before → after; saves only with {apply: true}.
  if (path === '/api/p365/refresh-bill' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = await body();
    const no = String(input?.order_no ?? '').replace(/^#/, '').trim();
    if (!/^\d{1,12}$/.test(no)) throw new BadRequest('ใส่เลขบิล Page365 (ตัวเลข)');
    const r = await refreshBill(env.DB, (p) => p365Call(env, p), no, { apply: input?.apply === true });
    if (!r) throw new BadRequest(`ไม่มีบิล #${no} ในระบบ`);
    if (r.saved) await audit(env.DB, user, 'p365.refresh_bill', no, { before: r.before, after: r.after });
    return json(r);
  }
  // One bill's discount corrected in Page365 itself (billDiscount.ts): shows the change; writes only with {apply: true, from: <total seen>}.
  if (path === '/api/p365/bill-discount' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = await body();
    const no = String(input?.order_no ?? '').replace(/^#/, '').trim();
    const to = Number(input?.total);
    if (!/^\d{1,12}$/.test(no)) throw new BadRequest('ใส่เลขบิล Page365 (ตัวเลข)');
    if (!Number.isInteger(to) || to <= 0) throw new BadRequest('ใส่ยอดใหม่เป็นจำนวนเต็ม');
    try {
      const r = await setBillTotal((p, init) => p365Call(env, p, init), no, to, { apply: input?.apply === true, from: input?.from == null ? null : Number(input.from) });
      if (!r) throw new BadRequest(`ไม่พบบิล #${no} ใน Page365`);
      if (r.saved) await audit(env.DB, user, 'p365.bill_discount', no, { before: r.before, after: r.after, stage: r.stage });
      return json(r);
    } catch (err) { if (err instanceof P365Error) throw new BadRequest(err.message); throw err; }
  }
  if (path === '/api/page-split/bill' && method === 'PUT') {
    const input = await body();
    const no = String(input?.order_no ?? '').replace(/^#/, '').trim();
    const page = input?.page === null ? null : (String(input?.page) as ShopPage);
    if (!/^\d{1,12}$/.test(no)) throw new BadRequest('ใส่เลขบิล Page365 (ตัวเลข)');
    if (page !== null && !PAGES.includes(page)) throw new BadRequest('เลือกเพจหลัก เพจสอง หรือไม่ทราบเพจ');
    const o = await choosePage(env.DB, no, page, user);
    if (!o) throw new BadRequest(`ไม่พบบิล #${no} ในยอดขายที่ดึงมา`);
    if ((await loadSplit(env.DB)).on) await refreshP365Day(env, o.date);
    await audit(env.DB, user, 'page.choose', no, { page, date: o.date, total: o.total });
    return json({ ok: true, bill: o });
  }
  // Bills not counted as sales (p365.ts EXCLUDED_KEY): list, mark one (removed from the day at once), or count it again.
  if (path === '/api/p365/excluded' && method === 'GET') return json({ bills: (await loadExcluded(env.DB)).reverse() });
  if (path === '/api/p365/excluded' && (method === 'POST' || method === 'DELETE')) {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = method === 'POST' ? await body() : null;
    const no = String(input?.order_no ?? url.searchParams.get('order_no') ?? '').replace(/^#/, '').trim();
    if (!/^\d{1,12}$/.test(no)) throw new BadRequest('ใส่เลขบิล Page365 (ตัวเลข)');
    const list = await loadExcluded(env.DB);
    if (method === 'DELETE') {
      const was = list.find((x) => x.order_no === no);
      if (!was) throw new BadRequest(`บิล #${no} ไม่อยู่ในรายการไม่นับ`);
      await saveExcluded(env.DB, list.filter((x) => x.order_no !== no));
      await audit(env.DB, user, 'p365.exclude.undo', no, was);
      return json({ ok: true, note: `บิล #${no} จะกลับมานับเมื่อดึงหรืออัปโหลดวันที่ ${was.date} อีกครั้ง` });
    }
    const o = await env.DB.prepare('SELECT order_no, date, total, units FROM p365_orders WHERE order_no = ?').bind(no).first<{ order_no: string; date: string; total: number; units: number }>();
    if (!o) throw new BadRequest(`ไม่พบบิล #${no} ในยอดขายที่ดึงมา`);
    if (!list.some((x) => x.order_no === no)) list.push({ order_no: no, date: o.date, total: o.total, units: o.units, why: String(input?.why ?? '').trim().slice(0, 200) || 'ไม่นับ', by: user, at: new Date().toISOString() });
    await saveExcluded(env.DB, list);
    await env.DB.prepare('DELETE FROM p365_orders WHERE order_no = ?').bind(no).run();
    await refreshP365Day(env, o.date);
    await audit(env.DB, user, 'p365.exclude', no, o);
    return json({ ok: true, bill: o });
  }
  if (path === '/api/p365/orders' && method === 'GET') {
    const date = url.searchParams.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const [orders, settings] = await Promise.all([loadOrders(env.DB, [date]), loadSettings(env.DB)]);
    return json({ date, fees: settings.order_fees, orders: orders.map(({ name_hash: _h, ...o }) => ({ ...o, fees: orderFees(o, settings.order_fees) })) });
  }
  // Admins' order notes in the chat vs what Page365 holds (phase 0 of filling Page365 orders automatically).
  // Phase 1: put a note's items into the customer's Page365 draft (a person presses the button; the draft stays a draft).
  // สั่งผลิต (/catalog/production): tracking list of production orders (worker/production.ts).
  if (path === '/api/production' && method === 'GET') return json({ items: await listProduction(env.DB) });
  if (path === '/api/production' && method === 'POST') {
    const input = await body();
    const idRaw = input?.id;
    const id = idRaw === undefined || idRaw === null ? null : Number(idRaw);
    if (id !== null && !Number.isInteger(id)) throw new BadRequest('id ไม่ถูกต้อง');
    const saved = await saveProduction(env.DB, user, id, validateProduction(input));
    await audit(env.DB, user, id === null ? 'production.add' : 'production.update', String(saved), { code: input?.code, stage: input?.stage });
    return json({ ok: true, id: saved });
  }
  if (path === '/api/production' && method === 'DELETE') {
    const id = Number(url.searchParams.get('id'));
    if (!(await deleteProduction(env.DB, id))) throw new BadRequest('ไม่พบรายการนี้');
    await audit(env.DB, user, 'production.delete', String(id), {});
    return json({ ok: true });
  }
  // ตัวแทน (/substitutes): a sold-out model filled into Page365 bills as another one (worker/substitutes.ts).
  if (path === '/api/substitutes' && method === 'GET') return json({ items: await listSubstitutes(env.DB) });
  if (path === '/api/substitutes' && method === 'POST') {
    const input = await body();
    try {
      const r = await saveSubstitute(env.DB, user, input?.code, input?.sub, input?.note);
      await audit(env.DB, user, 'substitute.set', r.code, r);
      return json({ ok: true, ...r });
    } catch (err: any) { throw new BadRequest(err?.message ?? String(err)); }
  }
  if (path === '/api/substitutes' && method === 'DELETE') {
    const code = url.searchParams.get('code') ?? '';
    if (!(await deleteSubstitute(env.DB, code))) throw new BadRequest('ไม่พบตัวแทนนี้');
    await audit(env.DB, user, 'substitute.delete', subKey(code), {});
    return json({ ok: true });
  }
  if (path === '/api/p365/session' && method === 'GET') return json(await sessionStatus(env));
  if (path === '/api/order-notes/plan' && method === 'GET') {
    const note = await loadNote(env.DB, url.searchParams.get('mid') ?? '');
    if (!note) throw new BadRequest('ไม่พบบรรทัดสรุปนี้');
    try { return json(await planFill(env, note)); } catch (err) { if (err instanceof P365Error) throw new BadRequest(err.message); throw err; }
  }
  if (path === '/api/order-notes/fill' && method === 'POST') {
    const input = await body();
    const note = await loadNote(env.DB, String(input?.mid ?? ''));
    if (!note) throw new BadRequest('ไม่พบบรรทัดสรุปนี้');
    if (note.filled_at) throw new BadRequest(`ใส่ไปแล้วโดย ${note.filled_by} (#${note.fill_order_no})`);
    try {
      // One bill pressed by a person may go ahead with warnings it was shown; "fill all" may not.
      const r = await applyFill(env, note, { address: input?.address, allowWarnings: input?.allow_warnings === true });
      await markFill(env.DB, note.mid, { by: user, order_no: r.order.no, error: null });
      await audit(env.DB, user, 'p365.fill', String(r.order.no), { mid: note.mid, lines: r.plan.lines.map((l) => `${l.sku}×${l.qty}`), total: r.order.total });
      return json({ ok: true, order_no: r.order.no, total: r.order.total });
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      await markFill(env.DB, note.mid, { by: user, order_no: null, error: msg });
      await audit(env.DB, user, 'p365.fill_failed', note.mid, { error: msg });
      throw new BadRequest(msg);
    }
  }
  // Phase 3: open + fill drafts by themselves when a note arrives (autoFill.ts). Switch, a read-only check, a manual run.
  if (path === '/api/order-notes/auto' && method === 'GET') return json({ on: await autoFillOn(env.DB) });
  if (path === '/api/order-notes/auto' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    await setAutoFill(env.DB, on);
    await audit(env.DB, user, 'p365.auto_fill', on ? 'on' : 'off', {});
    return json({ on });
  }
  // Accuracy of the order-note flow (fillAudit.ts): per day + recent edited bills; a step by hand for backfilling.
  if (path === '/api/order-notes/accuracy' && method === 'GET') return json(await accuracy(env.DB, Math.min(Number(url.searchParams.get('days') ?? 7) || 7, 30)));
  if (path === '/api/order-notes/audit-run' && method === 'POST') return json({ written: await auditStep(env, { force: true, limit: 15 }) });
  // Deleting drafts nobody will send (draftCleanup.ts): GET = switch + what it would do now (nothing deleted).
  if (path === '/api/order-notes/cleanup' && method === 'GET') return json({ on: await cleanupOn(env.DB), preview: await cleanupDrafts(env, { apply: false, limit: 20 }) });
  if (path === '/api/order-notes/cleanup' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    await setCleanup(env.DB, on);
    await audit(env.DB, user, 'p365.draft_cleanup', on ? 'on' : 'off', {});
    return json({ on });
  }
  // A corrected summary changes the bill already made (noteCorrection.ts): GET = switch + what it would have done
  // with recent real notes (Page365 read only); PUT = the switch, owner only.
  if (path === '/api/order-notes/correction' && method === 'GET') {
    const n = (k: string, d: number, max: number) => { const v = Number(url.searchParams.get(k) ?? d); return Math.min(Math.max(Number.isFinite(v) ? v : d, 0), max); };
    return json({ on: await correctionOn(env.DB), preview: await previewCorrections(env, { days: n('days', 10, 30), limit: n('limit', 10, 12), offset: n('offset', 0, 500) }) });
  }
  if (path === '/api/order-notes/correction' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    await setCorrection(env.DB, on);
    await audit(env.DB, user, 'p365.note_correction', on ? 'on' : 'off', {});
    return json({ on });
  }
  // Bill cases also sent to Max's bot (caseForward.ts): GET = switch, whether the secrets are in, last result, a sample; PUT = the switch, owner only.
  // AI order summaries in the shadow (noteShadow.ts): match rate by day + latest misses; owners can run a batch now.
  if (path === '/api/note-shadow' && method === 'GET') return json(await shadowStats(env.DB));
  if (path === '/api/note-shadow/run' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json(await shadowStep(env as any, { force: true, n: Math.min(10, Number(url.searchParams.get('n')) || 5) }));
  }
  if (path === '/api/order-notes/case-done' && method === 'GET') return json({ closed: await recentClosed(env.DB) });
  if (path === '/api/order-notes/case-done' && method === 'POST') {
    const c = readClose(await body(), user);
    if ('error' in c) throw new BadRequest(c.error);
    return json(await closeBillCase(env.DB, c, (t: string) => postOrderChannel(env, () => t)));
  }
  if (path === '/api/order-notes/case-forward' && method === 'GET') return json(await caseForwardStatus(env));
  if (path === '/api/order-notes/case-forward' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.on === true;
    await setCaseForward(env.DB, on);
    await audit(env.DB, user, 'p365.case_forward', on ? 'on' : 'off', {});
    return json({ on });
  }
  // A sample "needs a person" message into the order-problems channel, so the team sees what it looks like.
  if (path === '/api/order-notes/test-discord' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    if (url.searchParams.get('kind') === 'miss') await tellMiss(env, { mid: 'test', psid: '', at: new Date().toISOString(), text: 'โอน349 ธนชาต\n301/1 เอวสามสี่ สองตัว', name_hash: null }, 'ข้อความทดสอบ (ไม่ใช่ลูกค้าจริง)');
    else await tell(env, { mid: 'test', psid: '', at: new Date().toISOString(), text: '501/1 31\ncod 249', name_hash: null }, null, 'ข้อความทดสอบ (ไม่ใช่ลูกค้าจริง)', ['ตัวอย่าง: 501/1 ไม่มีไซส์ 31 — รุ่นนี้มี 28, 29, 30, 32, 34, 36 · ต้องถามลูกค้าใหม่']);
    await audit(env.DB, user, 'p365.test_discord', 'order-problems', {});
    return json({ ok: true, channel: env.DISCORD_ORDER_WEBHOOK_URL ? 'ห้องออเดอร์มีปัญหา' : 'ห้องรายงานแอด (ยังไม่ได้ตั้งห้องใหม่)' });
  }
  if (path === '/api/order-notes/draft-check' && method === 'GET') {
    const note = await loadNote(env.DB, url.searchParams.get('mid') ?? '');
    if (!note) throw new BadRequest('ไม่พบบรรทัดสรุปนี้');
    const draft = await findDraft(env, note.psid, note.at);
    const who = draft ? null : await customerFor(env, note.psid);
    return json({ draft: draft ? { no: draft.no, items: draft.items.length } : null, customer: who ? { conversation_id: who.conversation_id, customer_id: who.customer_id, has_name: !!who.name } : null });
  }
  // Notes the parser couldn't read (problem channel told; resolved once the format is learnt).
  if (path === '/api/order-notes/misses' && method === 'GET') return json({ misses: await loadMisses(env.DB) });
  // The sweep by hand (owner/admin): picks up missed notes and runs the oldest waiting one.
  if (path === '/api/order-notes/sweep' && method === 'POST') return json({ result: await sweepNotes(env, { force: true }) });
  if (path === '/api/order-notes/auto-run' && method === 'POST') {
    const note = await loadNote(env.DB, String((await body())?.mid ?? ''));
    if (!note) throw new BadRequest('ไม่พบบรรทัดสรุปนี้');
    if (note.filled_at) throw new BadRequest('ใส่ไปแล้ว');
    const r = await autoFillNote(env, note, { force: true });
    await audit(env.DB, user, 'p365.auto_run', note.mid, r);
    return json(r);
  }
  // Which Claude models the shop's key/workspace accepts (tiny request each) — for the address reader's model choice.
  if (path === '/api/ai-check' && method === 'GET') {
    const models = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
    const out: Record<string, string> = {};
    for (const model of models) {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': env.ANTHROPIC_API_KEY ?? '', 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...((env as any).ANTHROPIC_WORKSPACE_ID ? { 'anthropic-workspace-id': (env as any).ANTHROPIC_WORKSPACE_ID } : {}) },
        body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: 'ok' }] }),
      });
      out[model] = `${r.status} ${(await r.text()).slice(0, 160)}`;
    }
    return json({ colo: (req as any).cf?.colo ?? null, out });
  }
  // The day's sales for Max (Log tab): customer, bill and stage live from Page365, totals.
  if (path === '/api/order-notes/sales' && method === 'GET') {
    const date = url.searchParams.get('date') ?? bkkDate(0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const notes = await loadNotes(env.DB, date);
    const day = await dayOrders(env, notes);
    // Once the day's file is uploaded: which notes became bills, which didn't, which bills have no note.
    const uploads = await loadUploads(env.DB, [date]);
    let recon = null;
    if (uploads.has(date)) {
      const around = [-1, 0, 1].map((d) => new Date(Date.parse(`${date}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10));
      const orders = await loadOrders(env.DB, around);
      const links = new Map(checkNotes(notes, orders).filter((c) => c.order_no).map((c) => [c.mid, String(c.order_no)]));
      for (const n of notes) if (n.fill_order_no) links.set(n.mid, String(n.fill_order_no)); // the bill the system filled wins
      recon = reconcile(day.rows, links, orders.filter((o) => o.date === date).map((o) => ({ order_no: o.order_no, total: o.total, created_at: o.created_at })));
    }
    return json({ date, ...day, recon });
  }
  if (path === '/api/order-notes/days' && method === 'GET') return json({ days: await noteDays(env.DB, 14) });
  if (path === '/api/order-notes' && method === 'GET') {
    const date = url.searchParams.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const around = [-1, 0, 1].map((d) => new Date(Date.parse(`${date}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10));
    const [notes, orders, uploads] = await Promise.all([loadNotes(env.DB, date), loadOrders(env.DB, around), loadUploads(env.DB, [date])]);
    const checks = checkNotes(notes, orders);
    const cat = await catalogFor(env.DB, checks.flatMap((c) => c.items.map((i) => i.code)));
    const linked = new Set(checks.map((c) => c.order_no).filter(Boolean));
    return json({ date, uploaded: uploads.has(date), orders: orders.filter((o) => o.date === date).length,
      orders_without_note: orders.filter((o) => o.date === date && !linked.has(o.order_no)).length, notes: withCatalog(checks, cat) });
  }
  if (path === '/api/p365/recredit' && method === 'POST') {
    const input = await body();
    const date = String(input?.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const credits = await recreditDates(env.DB, [date]);
    await audit(env.DB, user, 'p365.recredit', date, credits);
    return json({ date, credits: credits[date] ?? null });
  }

  // ---- Discord bot: a test question with buttons ----
  // Preview of the daily AI cost message for #report (nothing is sent).
  if (path === '/api/ai-cost' && method === 'GET') { const f = await aiCostFacts(env.DB, url.searchParams.get('date') || bkkDate(1)); return json({ ...f, text: aiCostText(f) }); }
  if (path === '/api/goal' && method === 'GET') return json(await loadGoal(env, url.searchParams.get('month'), 'shop'));
  // A note from the owners to the deciders, posted by the bot (e.g. the plan summary for Max).
  if (path === '/api/discord/announce' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const text = String((await body())?.text ?? '').trim();
    if (!text || text.length > 2000) throw new BadRequest('ข้อความต้องมี 1–2000 ตัวอักษร');
    if (!(await postToDeciders(env, (mention) => text.replaceAll('{mention}', mention || 'ทีม')))) throw new BadRequest('ส่งเข้า Discord ไม่สำเร็จ');
    await audit(env.DB, user, 'discord.announce', 'discord', { chars: text.length });
    return json({ ok: true });
  }
  if (path === '/api/post-ideas' && method === 'GET') return json(await buildPostIdeas(env));
  if (path === '/api/post-ideas/send' && method === 'POST') {
    const r = await sendPostIdeas(env);
    if (!r.sent) throw new BadRequest('ส่งเข้า Discord ไม่สำเร็จ — เช็กการตั้งค่าบอท');
    return json(r);
  }
  if (path === '/api/goal/scale-check' && method === 'POST') {
    const r = await scaleCheck(env);
    await audit(env.DB, user, 'goal.scale_check', 'shop', r);
    return json(r);
  }

  // The bot account itself (questions with buttons): picture via its own profile, name via its nickname in the server.
  if (path === '/api/discord/persona' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CHANNEL_ID || !env.ASSETS) throw new BadRequest('ยังตั้งค่าบอท Discord ไม่ครบ');
    const r = await setBotPersona(env);
    await audit(env.DB, user, 'discord.persona', 'discord', r);
    if (!r.avatar && !r.nick) throw new BadRequest(`Discord ไม่ยอม: ${r.error ?? '?'}`);
    return json(r);
  }
  if (path === '/api/discord/test' && method === 'POST') {
    if (!approvalsEnabled(env)) throw new BadRequest('ยังตั้งค่าบอท Discord ไม่ครบ (DISCORD_BOT_TOKEN / DISCORD_APP_PUBLIC_KEY / DISCORD_CHANNEL_ID)');
    if (url.searchParams.get('kind') === 'upload') {
      // The 10:00 reminder, sent now for yesterday whether or not the file is in (pressing "uploaded" still checks).
      if (!(await postUploadReminder(env, bkkDate(1), thaiDay(bkkDate(1))))) throw new BadRequest('ส่งเข้า Discord ไม่สำเร็จ');
      await audit(env.DB, user, 'p365.reminder_test', bkkDate(1), {});
      return json({ ok: true });
    }
    const p = { id: crypto.randomUUID(), created_at: new Date().toISOString(), kind: 'test', entity_id: 'test', entity_name: 'ข้อความทดสอบ (ไม่แตะแอดจริง)', rule_id: 'test',
      plan: `ทดสอบปุ่มโดย ${user}`, detail: '{}', status: 'pending', decided_by: null, decided_at: null, message_id: null } as unknown as Proposal;
    await saveProposals(env.DB, [p]);
    const id = await postProposal(env, p);
    if (!id) throw new BadRequest('ส่งเข้า Discord ไม่สำเร็จ — เช็กว่าบอทมีสิทธิ์ View Channel + Send Messages ในห้องนั้น และ token ถูกต้อง');
    await env.DB.prepare('UPDATE proposals SET message_id = ? WHERE id = ?').bind(id, p.id).run();
    return json({ ok: true });
  }

  // ---- Messenger webhook: who came from which ad ----
  if (path === '/api/webhook' && method === 'GET') return json(await webhookStatus(env, `${url.origin}/webhook/meta`));
  // Purchases to Meta from Page365 orders (worker/metaPurchases.ts): settings, what was sent, a manual / dry run.
  if (path === '/api/meta/purchases' && method === 'GET') {
    const [config, rows] = await Promise.all([loadCapi(env.DB), recentPurchases(env.DB)]);
    return json({ config, rows });
  }
  if (path === '/api/meta/purchases/config' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const cfg = await saveCapi(env.DB, await body()).catch((err) => { throw new BadRequest(err.message); });
    await audit(env.DB, user, 'meta.capi.config', cfg.mode, { dataset_id: cfg.dataset_id, live_from: cfg.live_from });
    return json(cfg);
  }
  // Per-day corrections to Meta's purchases (metaAdjust.ts): list, add from purchases we sent by mistake, remove a day.
  if (path === '/api/meta/adjustments' && method === 'GET') return json({ days: await adjustmentDays(env.DB) });
  if (path === '/api/meta/adjustments/from-sent' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = await body();
    const from = String(input?.from ?? ''), to = String(input?.to ?? '');
    if (!Date.parse(from) || !Date.parse(to)) throw new BadRequest('ต้องมีช่วงเวลาที่ส่ง (from, to)');
    const r = await seedFromSent(env.DB, from, to, String(input?.reason ?? 'ส่งซ้ำโดยระบบ').slice(0, 100), user);
    const dates = (await adjustmentDays(env.DB)).map((d) => d.date);
    const credits = await recreditDates(env.DB, [...new Set(dates)]);
    await audit(env.DB, user, 'meta.adjust.seed', `${from}..${to}`, { ...r, credits });
    return json({ ...r, recredited: Object.keys(credits) });
  }
  // Lock / unlock a day's stored hourly purchases against re-fetching (when they were stored before Meta's numbers went wrong).
  if (path === '/api/meta/lock-hours' && method === 'GET') return json({ days: [...await lockedHourDays(env.DB)].sort() });
  if (path === '/api/meta/lock-hours' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const input = await body();
    const date = String(input?.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    if (input?.locked === false) await env.DB.prepare('DELETE FROM meta_capi WHERE key = ?').bind(`lock_hours:${date}`).run();
    else await env.DB.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(`lock_hours:${date}`, String(input?.reason ?? '').slice(0, 100) || user).run();
    await audit(env.DB, user, 'meta.lock_hours', date, { locked: input?.locked !== false });
    return json({ days: [...await lockedHourDays(env.DB)].sort() });
  }
  if (path === '/api/meta/adjustments' && method === 'DELETE') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const date = url.searchParams.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    await env.DB.prepare('DELETE FROM meta_adjustments WHERE date = ?').bind(date).run();
    const credits = await recreditDates(env.DB, [date]);
    await audit(env.DB, user, 'meta.adjust.delete', date, credits);
    return json({ ok: true });
  }
  // One bill, sent for real now (a person asked for it, e.g. the first bill of the new flow); refuses bills not sold yet or already sent.
  if (path === '/api/meta/purchases/send-one' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const no = Number((await body())?.order_no);
    if (!Number.isInteger(no)) throw new BadRequest('เลขบิลไม่ถูกต้อง');
    const r = await sendOne(env, no).catch((err) => { throw new BadRequest(err.message); });
    await audit(env.DB, user, 'meta.capi.send_one', String(no), r);
    return json(r);
  }
  // Does a Purchase we send reach the ads? Meta's hourly purchases for a day now vs what we stored earlier (read-only).
  if (path === '/api/meta/compare-day' && method === 'GET') {
    const date = url.searchParams.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const now = await metaFor(env).hourlyConversions(date);
    const { results: stored } = await env.DB.prepare('SELECT campaign_id, SUM(purchases) purchases, SUM(value) value FROM conversion_hours WHERE date = ? GROUP BY campaign_id').bind(date).all<{ campaign_id: string; purchases: number; value: number }>();
    const fetched = await env.DB.prepare('SELECT fetched_at FROM conversion_days WHERE date = ?').bind(date).first<{ fetched_at: string }>();
    const sum = (xs: { purchases: number }[]) => xs.reduce((t, x) => t + Number(x.purchases), 0);
    const val = (xs: { value?: number; purchase_value?: number }[]) => xs.reduce((t, x) => t + Number(x.value ?? x.purchase_value ?? 0), 0);
    return json({ date, stored_at: fetched?.fetched_at ?? null, stored: { purchases: sum(stored), value: val(stored) }, meta_now: { purchases: sum(now), value: val(now as any) } });
  }
  // When a sale is sent: at the admin's note (default) or when the bill is sent. Preview = today's notes, nothing sent.
  if (path === '/api/meta/purchases/source' && method === 'GET') return json({ source: await captureSource(env.DB) });
  if (path === '/api/meta/purchases/source' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const source = (await body())?.source === 'bill' ? 'bill' : 'note';
    // Switching to "bill" starts its own clock: bills opened before it were already sent at the note.
    const prev = await captureSource(env.DB);
    const stmts = [env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('source', ?)").bind(source)];
    if (source !== prev) stmts.push(env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('source_at', ?)").bind(new Date().toISOString()));
    await env.DB.batch(stmts);
    await audit(env.DB, user, 'meta.capi.source', source, {});
    return json({ source });
  }
  // Meta's purchases hour by hour vs the sales we sent (hourCheck.ts): a dry run — the Discord text is returned, never posted.
  // Page365 bill cards Meta counted as purchases (billCards.ts): GET = what would be subtracted (writes nothing);
  // PUT {on} (owner) switches the correction on/off — on writes the last 14 days at once, then 07:30 keeps it current.
  if (path === '/api/meta/card-correction' && method === 'GET') {
    const to = url.searchParams.get('to') ?? bkkDate(1), from = url.searchParams.get('from') ?? to;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const dates = windowDates(`range:${from}:${to}` as Window).slice(0, 14);
    const plans = [];
    for (const d of dates) plans.push(await cardCorrections(env.DB, d));
    return json({ on: await cardCorrectionOn(env.DB), plans });
  }
  if (path === '/api/meta/card-correction' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = Boolean((await body())?.on);
    await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('card_correction', ?)").bind(on ? 'on' : 'off').run();
    let plans: Awaited<ReturnType<typeof applyCardCorrections>> = [];
    if (on) plans = await applyCardCorrections(env.DB, windowDates('last_14d'), user);
    else await env.DB.prepare("DELETE FROM meta_adjustments WHERE reason = ?").bind(CARD_REASON).run();
    await audit(env.DB, user, 'meta.card_correction', on ? 'on' : 'off', { purchases: plans.reduce((t, p) => t + p.purchases, 0) });
    return json({ on, plans });
  }
  if (path === '/api/meta/hour-check' && method === 'GET') {
    const to = url.searchParams.get('to') ?? bkkDate(1), from = url.searchParams.get('from') ?? to;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const dates = windowDates(`range:${from}:${to}` as Window).slice(0, 14);
    const days = await hourCheck(env.DB, metaFor(env), dates);
    return json({ posted: false, days: days.map((d) => ({ ...d, text: hourCheckText(d) })) });
  }
  if (path === '/api/meta/purchases/note-preview' && method === 'GET') {
    const date = url.searchParams.get('date') ?? bkkDate(0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const notes = await loadNotes(env.DB, date);
    const plan = await planNotePurchases(env.DB, notes);
    const sent = await env.DB.prepare("SELECT mid, status, detail FROM note_purchases WHERE at >= ? AND at < ?").bind(new Date(`${date}T00:00:00+07:00`).toISOString(), new Date(Date.parse(`${date}T00:00:00+07:00`) + 86_400_000).toISOString()).all<{ mid: string; status: string; detail: string | null }>();
    const st = new Map(sent.results.map((r) => [r.mid, r]));
    const text = new Map(notes.map((n) => [n.mid, n.text.replace(/\s+/g, ' ')]));
    return json({ date, source: await captureSource(env.DB), rows: plan.map((p) => ({ ...p, text: text.get(p.mid), status: st.get(p.mid)?.status ?? null, detail: st.get(p.mid)?.detail ?? null })) });
  }
  if (path === '/api/meta/purchases/sync' && method === 'POST') {
    const dry = url.searchParams.get('dry') === '1';
    if (!dry && role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const r = await syncPurchases(env, { dry }).catch((err) => { throw new BadRequest(err.message); });
    if (!dry) await audit(env.DB, user, 'meta.capi.sync', r.mode, { sent: r.sent.length, error: r.error });
    return json(r);
  }
  // Datasets (pixels) the Meta token can see — the one linked to the Page receives purchases from chat orders.
  if (path === '/api/meta/datasets' && method === 'GET') {
    if (!env.META_ACCESS_TOKEN) throw new BadRequest('ยังไม่ได้ตั้ง META_ACCESS_TOKEN');
    const v = env.META_API_VERSION ?? 'v21.0';
    const get = async (p: string) => {
      const r = await fetch(`https://graph.facebook.com/${v}/${p}${p.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(env.META_ACCESS_TOKEN!)}`);
      const b: any = await r.json().catch(() => ({}));
      return b.error ? { error: b.error.message } : b;
    };
    const fields = 'id,name,last_fired_time,is_unavailable,owner_business{id,name}';
    const accounts = ['act_2149666808519411', 'act_822911542923398', 'act_3743524862582232', 'act_752083272582459'];
    const byAccount = await Promise.all(accounts.map(async (a) => ({ account: a, ...(await get(`${a}/adspixels?fields=${fields}`)) })));
    const businesses = await get('me/businesses?fields=id,name');
    const owned = await Promise.all(((businesses.data ?? []) as { id: string; name: string }[]).slice(0, 5).map(async (b) => ({ business: b.name, ...(await get(`${b.id}/owned_pixels?fields=${fields}`)) })));
    // The dataset Meta links to the Page for business messaging (GET /{page}/dataset with the page token).
    const pg = await pageOf(env).catch(() => null);
    const page = pg ? { page: pg.name, page_id: pg.id, ...(await fetch(`https://graph.facebook.com/${v}/${pg.id}/dataset?access_token=${encodeURIComponent(pg.token)}`).then((r) => r.json() as Promise<Record<string, unknown>>).catch((e) => ({ error: String(e) }))) } : null;
    return json({ page, byAccount, owned, businesses });
  }
  // ---- ห้องฝึก (docs/creative.md) ----
  if (path === '/api/studio/products/recommended' && method === 'GET') return json({ products: await studio.recommendedProducts(env.DB) });
  if (path === '/api/studio/products' && method === 'GET') return json({ products: await studio.listProducts(env.DB, url.searchParams.get('q') ?? '', false, Math.min(5000, Number(url.searchParams.get('limit')) || 300)) });
  if (path === '/api/studio/product-note' && method === 'PUT') { const b = await body(); await studio.saveProductNote(env.DB, b, user); await audit(env.DB, user, 'studio.note', String(b?.code ?? ''), {}); return json({ ok: true }); }
  if (path === '/api/studio/materials' && method === 'GET') {
    const [styles, examples, playbook] = await Promise.all([studio.listStyleCards(env.DB), studio.listExamples(env.DB), studio.currentPlaybook(env.DB)]);
    return json({ styles, examples, playbook, hooks: studio.HOOKS, reasons: studio.REASONS, ai: !!env.ANTHROPIC_API_KEY });
  }
  if (path === '/api/studio/style' && method === 'POST') { const id = await studio.saveStyleCard(env.DB, await body(), user); await audit(env.DB, user, 'studio.style', String(id), {}); return json({ id }); }
  if ((m = /^\/api\/studio\/style\/(\d+)$/.exec(path)) && method === 'DELETE') { await studio.deleteStyleCard(env.DB, Number(m[1])); await audit(env.DB, user, 'studio.style.delete', m[1], {}); return json({ ok: true }); }
  if (path === '/api/studio/style-ref' && method === 'POST') { const id = await studio.addStyleRef(env.DB, await req.formData().catch(() => { throw new BadRequest('อ่านไฟล์ไม่ได้'); }), user); return json({ id }); }
  if ((m = /^\/api\/studio\/style-ref\/(\d+)$/.exec(path)) && method === 'DELETE') { await env.DB.prepare('DELETE FROM style_refs WHERE id = ?').bind(Number(m[1])).run(); return json({ ok: true }); }
  if ((m = /^\/api\/studio\/picture\/(ref|cand)\/(\d+)$/.exec(path)) && method === 'GET') return studio.pictureResponse(env.DB, m[1] === 'ref' ? 'style_refs' : 'creative_candidates', Number(m[2]), url.searchParams.get('size') === 'full' ? 'full' : 'thumb');
  if (path === '/api/studio/example' && method === 'POST') { const id = await studio.addExample(env.DB, await body(), user); return json({ id }); }
  if ((m = /^\/api\/studio\/example\/(\d+)$/.exec(path)) && method === 'DELETE') { await env.DB.prepare('DELETE FROM caption_examples WHERE id = ?').bind(Number(m[1])).run(); return json({ ok: true }); }
  if (path === '/api/studio/playbook' && method === 'PUT') { const id = await studio.savePlaybook(env.DB, await body(), user); await audit(env.DB, user, 'studio.playbook', String(id), {}); return json({ id }); }
  if (path === '/api/studio/generate' && method === 'POST') {
    const b = await body();
    const r = await studio.generateCaptions(env, String(b?.code ?? ''), Number(b?.n ?? 6), user);
    await audit(env.DB, user, 'studio.generate', String(b?.code ?? ''), { batch: r.batch, n: r.candidates.length, ...r.tokens });
    return json(r);
  }
  if (path === '/api/studio/image-prompt' && method === 'GET') return json(await studio.learnedImagePrompt(env, url.searchParams.get('code') ?? '', Number(url.searchParams.get('style_id'))));
  // The site makes the picture itself (OpenAI); off without OPENAI_API_KEY, capped per day.
  if (path === '/api/studio/image-ai' && method === 'GET') return json(await imageAi.imageAiStatus(await imageAi.withOpenAiKey(env)));
  // Bills sent to the customer by themselves (worker/autoSend.ts): mode + the dry run's list; owners switch it.
  if (path === '/api/order-notes/auto-send' && method === 'GET') return json({ mode: await autoSendMode(env.DB), wait_min: AUTO_SEND_WAIT, dry: await autoSendDry(env.DB), ready_mode: await autoReadyMode(env.DB), ready_dry: await autoSendDry(env.DB, 50, 'auto_ready_dry:') });
  // Every summarised bill still ยังไม่จ่าย → เตรียมส่ง now (autoSend.ts readySweep; normally every 30 min). Owners.
  if (path === '/api/order-notes/ready-sweep' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json(await readySweep(env as any, new Date(), { force: true }));
  }
  // Sent bills → เตรียมส่ง (worker/autoSend.ts moveToReady); owners switch it.
  if (path === '/api/order-notes/auto-ready' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.mode === 'on';
    await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('auto_ready', ?)").bind(on ? 'on' : 'dry').run();
    await audit(env.DB, user, 'auto_ready.switch', 'meta_capi', { mode: on ? 'on' : 'dry' });
    return json({ mode: on ? 'on' : 'dry' });
  }
  if (path === '/api/order-notes/auto-send' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const on = (await body())?.mode === 'on';
    await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('auto_send', ?)").bind(on ? 'on' : 'dry').run();
    await audit(env.DB, user, 'auto_send.switch', 'meta_capi', { mode: on ? 'on' : 'dry' });
    return json({ mode: on ? 'on' : 'dry' });
  }
  // Announce a post the system opened (owners), e.g. one launched before the announcement existed.
  if ((m = /^\/api\/studio\/announce\/(\d+)$/.exec(path)) && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const r = await env.DB.prepare(`SELECT detail FROM audit WHERE action = 'grokad.launched' AND target = ? ORDER BY at DESC LIMIT 1`).bind(m[1]).first<{ detail: string }>();
    let text = '';
    try { text = String(JSON.parse(r?.detail ?? '{}').text ?? ''); } catch { /* none */ }
    return json({ posted: await announceNewPost(env, Number(m[1]), text) });
  }
  // The central brain: notes for /brain; run now (owners; ?dry=1 = analyse only, nothing saved or posted).
  if (path === '/api/brain' && method === 'GET') return json({ notes: (await env.DB.prepare('SELECT id, at, trigger, plan, applied, text FROM brain_notes ORDER BY at DESC LIMIT 20').all()).results, choice: await brain.loadBrainChoice(env.DB), bounds: brain.BOUNDS });
  if (path === '/api/brain/run' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json(await runBrain(env, `manual:${user}`, { dry: url.searchParams.get('dry') === '1' }).catch((err) => { throw new BadRequest(err?.message ?? String(err)); }));
  }
  // The team's notes to the bot (teamInbox.ts): list; read Discord now (owners); switch one off.
  if (path === '/api/team-notes' && method === 'GET') return json({ notes: (await env.DB.prepare('SELECT * FROM team_notes ORDER BY at DESC LIMIT 50').all()).results });
  if (path === '/api/team-inbox/run' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json(await inboxStep(env as any, (system, content) => studio.askClaude(env, system, content, 800, 'low', 'inbox'), { force: true, stop: await teamStopFor(env) }).catch((err) => { throw new BadRequest(err?.message ?? String(err)); }));
  }
  if ((m = /^\/api\/team-notes\/(\d+)\/off$/.exec(path)) && method === 'POST') { await env.DB.prepare('UPDATE team_notes SET active = 0 WHERE id = ?').bind(m[1]).run(); await audit(env.DB, user, 'team_note.off', m[1], {}); return json({ ok: true }); }
  // Daily ads digest: preview (nothing posted) / post now (owners).
  if (path === '/api/ads-digest' && method === 'GET') { const d = await gatherDigest(env.DB); return json({ data: d, text: digestText(d) }); }
  if (path === '/api/ads-digest/post' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json(await postAdsDigest(env));
  }
  // Watchdog: preview (nothing posted) / test post (owners).
  if (path === '/api/watchdog' && method === 'GET') return json(await watchdog(env, { post: 'never' }));
  if (path === '/api/watchdog/test' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json(await watchdog(env, { post: 'always' }));
  }
  // Autopilot switches (worker/autopilot.ts): who decides what Discord used to ask.
  if (path === '/api/autopilot' && method === 'GET') return json(await autopilot.loadAutopilot(env.DB));
  if (path === '/api/autopilot' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const before = await autopilot.loadAutopilot(env.DB);
    const after = await autopilot.saveAutopilot(env.DB, await body());
    await audit(env.DB, user, 'autopilot.update', 'settings', { before, after });
    return json(after);
  }
  // The OpenAI key pasted on the Settings page (owners); the key itself never comes back.
  if (path === '/api/openai-key' && method === 'GET') return json(await imageAi.keyStatus(env));
  if (path === '/api/openai-key' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    await imageAi.saveKey(env.DB, (await body())?.key, user).catch((err) => { throw new BadRequest(err?.message ?? String(err)); });
    await audit(env.DB, user, 'openai.key.set', 'app_secrets', {});
    return json(await imageAi.keyStatus(env));
  }
  if (path === '/api/openai-key' && method === 'DELETE') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    await imageAi.removeKey(env.DB);
    await audit(env.DB, user, 'openai.key.removed', 'app_secrets', {});
    return json(await imageAi.keyStatus(env));
  }
  if (path === '/api/studio/image-ai' && method === 'POST') {
    const b = await body();
    return await imageAi.makeImage(await imageAi.withOpenAiKey(env), { code: String(b?.code ?? ''), style_id: Number(b?.style_id) || null, prompt: String(b?.prompt ?? '') }, user).catch((err) => { throw new BadRequest(err?.message ?? String(err)); });
  }
  if (path === '/api/studio/image-ai/settings' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const next = imageAi.cleanSettings({ ...(await imageAi.loadImageAi(env.DB)), ...(await body()) });
    await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('studio_image_ai', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(next)).run();
    await audit(env.DB, user, 'studio.image.ai.settings', 'settings', next);
    return json(next);
  }
  if (path === '/api/studio/image' && method === 'POST') {
    const id = await studio.addImageCandidate(env.DB, await req.formData().catch(() => { throw new BadRequest('อ่านไฟล์ไม่ได้'); }), user);
    await audit(env.DB, user, 'studio.image', String(id), {});
    // The AI's look comes back with the upload; a failed check never loses the image.
    const check = env.ANTHROPIC_API_KEY ? await studio.checkImage(env, id).catch((err) => ({ error: String(err?.message ?? err) })) : null;
    return json({ id, check });
  }
  if ((m = /^\/api\/studio\/check-image\/(\d+)$/.exec(path)) && method === 'POST') return json({ check: await studio.checkImage(env, Number(m[1])) });
  if ((m = /^\/api\/studio\/candidate\/(\d+)$/.exec(path)) && method === 'DELETE') { await studio.rejectCandidate(env.DB, Number(m[1])); await audit(env.DB, user, 'studio.reject', m[1], {}); return json({ ok: true }); }
  if (path === '/api/studio/pair' && method === 'GET') return json({ pair: await studio.nextPair(env.DB, url.searchParams.get('kind') === 'image' ? 'image' : 'caption', user, url.searchParams.get('code') ?? undefined) });
  if (path === '/api/studio/judge' && method === 'POST') {
    await studio.judge(env.DB, await body(), user);
    return json({ ok: true, trial: await settleTrial(env, user) });
  }
  if (path === '/api/studio/grok-results' && method === 'GET') return json({ rows: await grokAds.grokResults(env.DB) });
  if (path === '/api/studio/brief' && method === 'GET') return json(await loadBrief(env));
  // Budget / days / slots of the "(Grok)" test ads and the review switch (off | dry | on): owners only, it moves money.
  if (path === '/api/studio/ads-settings' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const b = await body();
    const next = await grokAds.saveStudioAds(env.DB, { budget: b?.budget, days: b?.days, max_active: b?.max_active, review: b?.review });
    await audit(env.DB, user, 'studio.ads_settings', 'studio_ads', next);
    return json({ grok_cfg: next });
  }
  if (path === '/api/studio/trial' && method === 'GET') { const [running, last] = await Promise.all([trial.trialStatus(env.DB), trial.lastTrial(env.DB)]); return json({ trial: running, last }); }
  if (path === '/api/studio/trial' && method === 'POST') { const id = await trial.startTrial(env.DB, await body(), user); await audit(env.DB, user, 'studio.trial.start', String(id), {}); return json({ id }); }
  if (path === '/api/studio/trial/step' && method === 'POST') {
    const r = await trial.trialStep(env, user);
    if (r.made || r.judged) await audit(env.DB, user, 'studio.trial.step', r.made?.code ?? 'judge', { ...r.made, judged: r.judged, ...r.tokens });
    return json({ ...r, trial_result: r.judged ? await settleTrial(env, user) : null });
  }
  // One test message to #studio-training, to check the bot may post there (Benz 2026-11-09).
  if (path === '/api/studio/trial/discord-test' && method === 'POST') {
    const channel = env.DISCORD_STUDIO_CHANNEL_ID;
    if (!env.DISCORD_BOT_TOKEN || !channel) throw new BadRequest('ยังไม่ได้ตั้ง DISCORD_BOT_TOKEN / DISCORD_STUDIO_CHANNEL_ID');
    const res = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, {
      method: 'POST', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '🧪 **ข้อความทดสอบ** ห้องนี้จะได้ผลทดสอบคู่มือแคปชันของห้องฝึก: ทุกครั้งที่คู่มือใหม่ครบ 20 คู่ จะบอกว่าชนะหรือแพ้ฉบับเดิม และใช้ฉบับไหนต่อ', allowed_mentions: { parse: [] } }),
    });
    const detail: any = await res.json().catch(() => ({}));
    await audit(env.DB, user, 'studio.trial.discord_test', channel, { status: res.status });
    return json({ ok: res.ok, status: res.status, error: res.ok ? null : detail?.message ?? null });
  }
  // A picture by link (Grok pastes the ChatGPT image link): fetched here, then resized and uploaded by the browser.
  if (path === '/api/studio/image-fetch' && method === 'GET') {
    const u = new URL(url.searchParams.get('url') ?? '', 'https://x');
    if (u.protocol !== 'https:' || u.hostname === 'x') throw new BadRequest('ต้องเป็นลิงก์ https ของรูป');
    const r = await fetch(u.toString(), { redirect: 'follow' });
    const type = r.headers.get('content-type') ?? '';
    if (!r.ok || !type.startsWith('image/')) throw new BadRequest(`เปิดรูปจากลิงก์นี้ไม่ได้ (${r.status} ${type || 'ไม่ใช่รูป'}) — ลิงก์อาจหมดอายุ ลองดาวน์โหลดแล้วอัปโหลดไฟล์แทน`);
    const buf = await r.arrayBuffer();
    if (buf.byteLength > 12_000_000) throw new BadRequest('รูปใหญ่เกิน 12 MB');
    return new Response(buf, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  }
  // "ตรวจ/เสนอตอนนี้": up to 6 sets, inside the request (a waitUntil gets ~30 s after the reply, too short).
  // Half-made "(Grok)" campaigns (paused, no ad set): GET lists them, POST {ids} deletes those ids if still empty.
  if (path === '/api/grok-ads/empty-campaigns' && (method === 'GET' || method === 'POST')) {
    const meta = metaFor(env) as any;
    const empty: { id: string; name: string }[] = await meta.emptyGrokCampaigns();
    if (method === 'GET') return json({ campaigns: empty });
    const b = await body();
    const want = new Set((Array.isArray(b?.ids) ? b.ids : []).map(String));
    const del = empty.filter((c) => want.has(c.id));
    for (const c of del) await meta.deleteCampaign(c.id);
    await audit(env.DB, user, 'grokad.cleanup', 'campaigns', { deleted: del });
    return json({ deleted: del, skipped: [...want].filter((id) => !del.some((c) => c.id === id)) });
  }
  // Put 🔁 / ❌ back on failed proposals (owners/admins), e.g. after a fix was deployed.
  if (path === '/api/grok-ads/retry-buttons' && method === 'POST') {
    const { results } = await env.DB.prepare(`SELECT set_id, message_id FROM grok_ads WHERE (status = 'failed' OR (status = 'working' AND (claimed_at IS NULL OR claimed_at < ?1))) AND message_id IS NOT NULL`).bind(new Date(Date.now() - 10 * 60_000).toISOString()).all<{ set_id: number; message_id: string }>();
    for (const g of results) {
      const res = await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_STUDIO_CHANNEL_ID}/messages/${g.message_id}`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
      const msg: any = await res.json().catch(() => ({}));
      const lines = String(msg.content ?? '').split('\n').filter((l: string) => !l.startsWith('🔧'));
      await editStudioMessage(env, g.message_id, [...lines, '🔧 แก้แล้ว กด 🔁 ลองใหม่ได้เลย'].join('\n'), grokRetryButtons(g.set_id));
    }
    await audit(env.DB, user, 'grokad.retry_buttons', 'grok_ads', { n: results.length });
    return json({ ok: true, n: results.length });
  }
  // Withdraw a (Grok) proposal (owners/admins: the path is outside /api/studio): edits the Discord message.
  if ((m = /^\/api\/grok-ads\/(\d+)\/withdraw$/.exec(path)) && method === 'POST') {
    const b = await body().catch(() => ({}));
    const msg = await grokAds.withdraw(env.DB, Number(m[1]), user);
    if (msg === null) throw new BadRequest('ถอนไม่ได้ (ไม่ได้รอกดอยู่)');
    if (msg) await editStudioMessage(env, msg, `🚫 **ถอนข้อเสนอนี้แล้ว** (ชุด#${m[1]}) — ${String(b?.reason ?? 'ต้องเป็นภาพใหม่และแคปชันใหม่ทั้งคู่ รอชุดใหม่')}`);
    await audit(env.DB, user, 'grokad.withdrawn', m[1], { reason: b?.reason ?? null });
    return json({ ok: true });
  }
  // Adopt hand-made "Grok …" campaigns now instead of at 07:30 (owners/admins: outside /api/studio).
  if (path === '/api/grok-ads/adopt' && method === 'POST') {
    const cfg = await grokAds.loadStudioAds(env.DB);
    const adopted = await grokAds.adoptExternal(env.DB, metaFor(env) as unknown as grokAds.ExternalMeta, cfg.days);
    await audit(env.DB, user, 'grokad.adopted', 'campaigns', adopted);
    const staged = await grokAds.stageGrok(env.DB);
    if (staged.length) await audit(env.DB, user, 'grokad.staged', 'campaigns', staged);
    return json({ adopted, staged, all: await grokAds.listExternal(env.DB) });
  }
  // Posts the system launched by itself since a time, sent to #studio-training for a look back (4 per call).
  if (path === '/api/studio/review-running' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as { since?: string };
    const since = /^\d{4}-\d{2}-\d{2}T/.test(String(b.since ?? '')) ? String(b.since) : new Date(Date.now() - 86_400_000).toISOString();
    const out = await grokAds.askReview(env, since, 4);
    await audit(env.DB, user, 'grokad.review_batch', 'grok_ads', out);
    return json(out);
  }
  if (path === '/api/studio/sets/run' && method === 'POST') { await studioCron(env, 6); return json({ ok: true, grok_ads: await grokAds.listGrokAds(env.DB) }); }
  if (path === '/api/studio/trial/stop' && method === 'POST') { await trial.stopTrial(env.DB); await audit(env.DB, user, 'studio.trial.stop', 'playbook', {}); return json({ ok: true }); }
  if (path === '/api/studio/playbook/undo' && method === 'POST') { const id = await trial.undoPlaybook(env.DB, user); await audit(env.DB, user, 'studio.playbook.undo', String(id), {}); return json({ id }); }
  if (path === '/api/studio/stats' && method === 'GET') return json(await studio.stats(env.DB));
  if (path === '/api/studio/meta-posts' && method === 'GET') return json({ posts: await studio.listMetaPosts(env.DB) });
  if (path === '/api/studio/meta-posts/import' && method === 'POST') {
    const got = await metaFor(env).activeAdPosts();
    const r = { ...(await studio.importMetaPosts(env.DB, got.ads)), post_error: got.post_error };
    await studio.seedRealCaptions(env.DB).catch(() => 0);
    await studio.seedRealImages(env.DB).catch(() => 0);
    await audit(env.DB, user, 'studio.meta_import', 'meta_posts', r);
    return json(r);
  }
  if (path === '/api/studio/meta-posts/image' && method === 'POST') { await studio.saveMetaPostImage(env.DB, await req.formData().catch(() => { throw new BadRequest('อ่านไฟล์ไม่ได้'); })); return json({ ok: true }); }
  if (path === '/api/studio/meta-posts/code' && method === 'PUT') { await studio.setMetaPostCode(env.DB, await body()); return json({ ok: true }); }
  if (path === '/api/studio/meta-posts/picture' && method === 'GET') return studio.metaPostPicture(env.DB, url.searchParams.get('key') ?? '', url.searchParams.get('size') === 'full' ? 'full' : 'thumb');
  if (path === '/api/studio/analyze-posts' && method === 'POST') {
    const r = await studio.analyzePosts(env, user);
    await audit(env.DB, user, 'studio.analyze', String(r.playbook_id), { posts: r.posts, ...r.tokens });
    return json(r);
  }
  if (path === '/api/studio/playbook/pending' && method === 'GET') return json({ pending: await studio.pendingPlaybook(env.DB) });
  if ((m = /^\/api\/studio\/playbook\/(\d+)\/approve$/.exec(path)) && method === 'POST') { const b = await body(); await studio.approvePlaybook(env.DB, Number(m[1]), b?.text, user); await audit(env.DB, user, 'studio.playbook.approve', m[1], {}); return json({ ok: true }); }
  if (path === '/api/studio/seed-real' && method === 'POST') return json({ added: await studio.seedRealCaptions(env.DB) });
  if (path === '/api/studio/sets' && method === 'GET') return json({ sets: await studio.listSets(env.DB), ready: await studio.readyProducts(env.DB), grok_ads: await grokAds.listGrokAds(env.DB), grok_external: await grokAds.listExternal(env.DB), grok_cfg: await grokAds.loadStudioAds(env.DB), gate_rejects: await grokAds.gateRejects(env.DB) });
  if (path === '/api/studio/passed' && method === 'GET') return json(await studio.passedFor(env.DB, url.searchParams.get('code') ?? ''));
  if (path === '/api/studio/sets' && method === 'POST') { const set = await studio.createSet(env, await body(), user); await audit(env.DB, user, 'studio.set', String(set.id), {}); return json({ set }); }
  if ((m = /^\/api\/studio\/sets\/(\d+)$/.exec(path)) && method === 'PUT') { const b = await body(); await studio.decideSet(env.DB, Number(m[1]), b?.status, user); await audit(env.DB, user, 'studio.set.decide', m[1], { status: b?.status }); return json({ ok: true }); }
  if (path === '/api/studio/image-tags' && method === 'GET') return json({ tags: await studio.imageTagStats(env.DB), dims: studio.IMAGE_TAGS });
  if (path === '/api/studio/meta-posts/tag' && method === 'POST') {
    const r = await studio.tagMetaPosts(env, url.searchParams.get('force') === '1');
    if (!r.left) {
      await studio.seedRealImages(env.DB).catch(() => 0);
      // Real pictures already in the room get the tags their post just got.
      await env.DB.prepare(`UPDATE creative_candidates SET tags = (SELECT p.tags FROM meta_posts p WHERE 'metaimg:' || p.key = creative_candidates.batch) WHERE kind = 'image' AND hook = 'real'`).run();
    }
    return json(r);
  }
  if ((m = /^\/api\/studio\/candidate\/(\d+)\/release$/.exec(path)) && method === 'POST') { await studio.releaseCandidate(env.DB, Number(m[1])); await audit(env.DB, user, 'studio.release', m[1], {}); return json({ ok: true }); }
  if (path === '/api/studio/candidates' && method === 'GET') return json({ candidates: await studio.listCandidates(env.DB, url.searchParams.get('code') ?? '', url.searchParams.get('kind') ?? undefined) });

  // ---- website feature requests from Discord (/ไอเดีย) ----
  if (path === '/api/requests' && method === 'GET') {
    // Opening the page also looks for Claude's PRs, so Benz hears about one without waiting for the 3-hourly sweep.
    await checkBuilds(env).catch((err) => console.error('request builds', err));
    return json({ items: await listRequests(env.DB), on: !!(env.DISCORD_REQUEST_CHANNEL_ID && env.DISCORD_BOT_TOKEN), build: buildEnabled(env) });
  }
  if (path === '/api/requests/picker' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const r = await postPicker(env);
    await audit(env.DB, user, 'requests.picker', 'discord', r);
    return json(r);
  }
  if (path === '/api/requests/register' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const r = await registerCommand(env);
    await audit(env.DB, user, 'requests.register', 'discord', r);
    return json(r);
  }
  // ---- answer bank for Meta's Business AI ----
  if (path === '/api/botkb' && method === 'GET') {
    const items = await listKb(env.DB);
    const rep = await env.DB.prepare(`SELECT target id, count(*) n, max(at) last FROM audit WHERE action = 'botkb.repeat' GROUP BY target`).all<{ id: string; n: number; last: string }>();
    return json({ items, repeats: Object.fromEntries(rep.results.map((r) => [r.id, { n: r.n, last: r.last }])), paste: kbPasteText(items.filter((x) => x.status === 'approved')), doc_live: await docLive(env) });
  }
  // The Google Doc Business AI reads (botKbDoc.ts). GET = switch + exactly what would be written (nothing sent).
  if (path === '/api/botkb/doc' && method === 'GET') {
    const s = await loadDocSettings(env.DB);
    return json({ ...s, has_key: !!env.GOOGLE_SA_KEY, sa_email: serviceEmail(env.GOOGLE_SA_KEY), live_now: await docLive(env), text: docText(await kbInBank(env.DB), thDate()) });
  }
  if (path === '/api/botkb/doc' && method === 'PUT') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    const b = (await body()) ?? {};
    const cur = await loadDocSettings(env.DB);
    const next = { doc_id: b.doc_id === undefined ? cur.doc_id : docIdFrom(String(b.doc_id)), live: b.live === undefined ? cur.live : b.live === true };
    if (b.doc_id !== undefined && String(b.doc_id).trim() && !next.doc_id) throw new BadRequest('ลิงก์ Google Doc ไม่ถูกต้อง');
    await saveDocSettings(env.DB, next);
    await audit(env.DB, user, 'botkb.doc_settings', 'settings', { before: cur, after: next });
    // Switching on writes the bank once, so the Doc matches it from the start.
    const sync = next.live && !cur.live ? await syncKbDoc(env, user) : null;
    return json({ ...next, sync });
  }
  if (path === '/api/botkb/doc/check' && method === 'POST') {
    try { return json(await checkDoc(env)); } catch (e) { throw new BadRequest((e as Error).message); }
  }
  if (path === '/api/botkb/doc/sync' && method === 'POST') {
    if (!(await docLive(env))) throw new BadRequest('ยังไม่ได้เปิดเขียน Google Doc');
    return json(await syncKbDoc(env, user));
  }
  if (path === '/api/botkb/remind-test' && method === 'POST') return json({ discord: await kbReminder(env, true) });
  if (path === '/api/botkb/applied' && method === 'POST') { const n = await markApplied(env.DB); await audit(env.DB, user, 'botkb.applied', 'bot_kb', { n }); return json({ applied: n }); }
  if (path === '/api/botkb/generate' && method === 'POST') return json(await kbRound(env, url.searchParams.get('mode') === 'faq' ? 'faq' : 'fix'));
  const kbe = /^\/api\/botkb\/(\d+)\/text$/.exec(path);
  if (kbe && method === 'PUT') {
    const b = (await body()) ?? {};
    const before = await env.DB.prepare('SELECT question, answer, rule FROM bot_kb WHERE id = ?').bind(Number(kbe[1])).first();
    const it = await editKb(env.DB, Number(kbe[1]), { question: String(b.question ?? ''), answer: String(b.answer ?? ''), rule: b.rule == null ? null : String(b.rule) }, user);
    if (!it) throw new BadRequest('ต้องมีทั้งคำถามและคำตอบ');
    await audit(env.DB, user, 'botkb.edit', String(it.id), { before, after: { question: it.question, answer: it.answer, rule: it.rule } });
    const live = await docLive(env);
    return json({ ...it, sync: live && (it.status === 'applied' || it.status === 'approved') ? await syncKbDoc(env, user) : null });
  }
  const kbm = /^\/api\/botkb\/(\d+)$/.exec(path);
  if (kbm && method === 'POST') {
    const st = String((await body())?.status ?? '');
    if (!['approved', 'rejected', 'proposed'].includes(st)) throw new BadRequest('status ต้องเป็น approved / rejected / proposed');
    const live = await docLive(env);
    const it = await setKbStatus(env.DB, Number(kbm[1]), st as 'approved', user, live);
    return json({ ...it, sync: live && it ? await syncKbDoc(env, user) : null });
  }
  if (path === '/api/chats/reredact' && method === 'POST') {
    if (role !== 'owner') throw new BadRequest('เฉพาะเจ้าของเท่านั้น');
    return json({ changed: await reRedactChats(env.DB) });
  }
  if (path === '/api/chats/insights' && method === 'POST') return json(await sendChatInsights(env, url.searchParams.get('scope') === 'today' ? 'today' : 'yesterday'));
  if (path === '/api/chats/report' && method === 'POST') return json(await sendChatReport(env, url.searchParams.get('scope') === 'yesterday' ? 'yesterday' : 'today'));
  // One test case through the real path (bot post + "จัดการจบแล้ว" button); its psid starts with TEST so it never blocks a customer.
  if (path === '/api/service/test' && method === 'POST') {
    if (!env.DISCORD_SERVICE_WEBHOOK_URL) throw new BadRequest('ยังไม่ได้ตั้ง DISCORD_SERVICE_WEBHOOK_URL');
    const at = new Date().toISOString();
    // The name is looked up for the latest real customer, so the test shows a name the way a real case would.
    const last = await env.DB.prepare('SELECT psid FROM chat_messages WHERE from_page = 0 ORDER BY at DESC LIMIT 1').first<{ psid: string }>();
    const posted = await serviceAlerts(env as any, [{ mid: `TEST-${at}`, psid: `TEST-${at}`, at, from_page: 0, text: '[ทดสอบระบบ] ส่งของผิดสีค่ะ', attachments: null, sender_app: null }],
      async () => (last ? customerName(env as any, last.psid) : null));
    return json({ posted });
  }
  if (path === '/api/service/preview' && method === 'GET') return json({ on: !!env.DISCORD_SERVICE_WEBHOOK_URL, cases: await servicePreview(env.DB, Math.min(30, Math.max(1, Number(url.searchParams.get('days') ?? 7)))) });
  if (path === '/api/chats/summary' && method === 'GET') return json(await chatSummary(env.DB, Math.min(30, Math.max(1, Number(url.searchParams.get('days') ?? 7)))));
  if (path === '/api/webhook/setup' && method === 'POST') {
    const r = await setupWebhook(env, `${url.origin}/webhook/meta`).catch((err) => { throw new BadRequest(err.message); });
    await audit(env.DB, user, 'webhook.setup', 'meta', r);
    return json(r);
  }
  if (path === '/api/ad-referrals' && method === 'GET') {
    const w = url.searchParams.get('window') as Window;
    const date = url.searchParams.get('date');
    const dates = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? [date] : [...windowDates((['last_7d', 'last_14d', 'last_30d'] as Window[]).includes(w) ? w : 'last_7d'), bkkDate(0)];
    return json({ dates, rows: await referralSummary(env.DB, dates) });
  }

  // ---- per-campaign costs from the team's sheet ----
  if (path === '/api/campaign-costs' && method === 'GET') {
    const { costs: cc, synced_at } = await loadCampaignCosts(env.DB);
    return json({ synced_at, campaigns: [...cc.values()] });
  }
  if (path === '/api/campaign-costs/sync' && method === 'POST') {
    const result = await syncCampaignCosts(env.DB, await loadSettings(env.DB));
    await audit(env.DB, user, 'campaign-costs.sync', 'sheet', result);
    if (result.error && !result.campaigns) throw new BadRequest(result.error);
    return json(result);
  }

  // ---- competitor watch (typed in by the team) ----
  if (path === '/api/competitors' && method === 'GET') return json(await listCompetitors(env.DB));
  if (path === '/api/competitors' && method === 'POST') {
    const c = await saveCompetitor(env.DB, await body());
    await audit(env.DB, user, 'competitor.save', c.id, { name: c.name });
    return json(c);
  }
  if (path === '/api/competitors/ads' && method === 'POST') {
    const a = await saveCompetitorAd(env.DB, await body());
    await audit(env.DB, user, 'competitor.ad', a.id, { name: a.promo || a.hook.slice(0, 60) });
    return json(a);
  }
  if ((m = path.match(/^\/api\/competitors\/ads\/([\w-]+)$/)) && method === 'DELETE') {
    await deleteCompetitorAd(env.DB, m[1]);
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/competitors\/([\w-]+)\/checks$/)) && method === 'POST') {
    await addCompetitorCheck(env.DB, m[1], await body());
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/competitors\/([\w-]+)$/)) && method === 'DELETE') {
    await deleteCompetitor(env.DB, m[1]);
    await audit(env.DB, user, 'competitor.delete', m[1], {});
    return json({ ok: true });
  }

  // ---- read-only helpers for the dashboard ----
  if (method === 'GET' && path === '/api/ideas') return json(await ideas(env));
  if (method === 'GET' && path === '/api/conversions') {
    const date = url.searchParams.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new BadRequest('วันที่ไม่ถูกต้อง');
    const w = url.searchParams.get('window') as Window;
    return json(await conversions(env, date, (['last_7d', 'last_14d', 'last_30d'] as Window[]).includes(w) ? w : 'last_14d'));
  }
  if (method === 'GET' && path === '/api/sales-report') {
    const w = url.searchParams.get('window') as Window;
    return json(await salesReport(env, (['last_7d', 'last_14d', 'last_30d'] as Window[]).includes(w) ? w : 'last_14d'));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/campaigns\/(\d+)\/stats$/))) return json(await campaignStats(env, m[1]));
  if (method === 'GET' && path === '/api/preview') {
    const be = url.searchParams.get('breakeven');
    return json(await preview(env, be === 'orders' || be === 'catalog' ? be : undefined));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/campaigns\/(\d+)\/daily$/))) {
    const w = url.searchParams.get('window') as Window;
    const { data } = await metaData(env);
    if (!data.entities.some((e) => e.level === 'campaign' && e.id === m![1])) return json({ error: 'ไม่พบแคมเปญ' }, 404);
    const days = await data.daily(m[1], (['last_7d', 'last_14d', 'last_30d'] as Window[]).includes(w) ? w : 'last_14d').catch((err) => {
      throw new BadRequest(err instanceof MetaCacheError ? err.message : friendlyMetaError(err));
    });
    return json({ days });
  }
  if (method === 'GET' && (m = path.match(/^\/api\/campaigns\/(\d+)\/posts$/))) {
    const posts = await campaignPosts(env.DB, env, m[1]).catch((err) => { throw new BadRequest(friendlyMetaError(err)); });
    return json({ posts });
  }
  if (method === 'GET' && (m = path.match(/^\/api\/campaigns\/(\d+)\/history$/))) {
    const adsets = await metaData(env).then(({ data }) => data.entities.filter((e) => e.level === 'adset' && e.campaign_id === m![1]).map((e) => e.id)).catch(() => []);
    return json(await campaignHistory(env.DB, m[1], adsets));
  }

  // ---- product catalog (/catalog) ----
  // The page syncs tab by tab: list tabs → fetch each CSV through here → send back only the changed rows.
  if (method === 'GET' && path === '/api/catalog') return json(await catalogMeta(env.DB, (await loadSettings(env.DB)).sheet_id));
  if (method === 'PUT' && path === '/api/catalog/sheet') {
    const id = parseSheetId((await body())?.sheet);
    await saveCatalogSheetId(env.DB, id);
    await audit(env.DB, user, 'catalog.sheet', id.slice(0, 6) + '…', {});
    return json({ ok: true });
  }
  if (method === 'GET' && path === '/api/catalog/rows') {
    const tab = url.searchParams.get('tab') ?? '';
    if (!tab) throw new BadRequest('ไม่มีชื่อแท็บ');
    const page = await catalogRows(env.DB, tab, url.searchParams.get('after') ?? '', Number(url.searchParams.get('limit') ?? 0) || undefined);
    // `v` = catalog_version: the browser keeps the page until the next sync changes the version.
    const cache = url.searchParams.get('v') ? 'private, max-age=604800, immutable' : 'no-store';
    return new Response(JSON.stringify(page), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } });
  }
  if (method === 'GET' && path === '/api/catalog/sheet') {
    const settings = await loadSettings(env.DB);
    const sheet = await catalogSheetId(env.DB, settings.sheet_id);
    if (!sheet) throw new BadRequest('ยังไม่ได้ใส่ลิงก์ Google Sheet SKU+Price ของแคตตาล็อก');
    return json({ tabs: await discoverTabs(sheet, settings.sheet_tabs) });
  }
  if (method === 'GET' && path === '/api/catalog/sheet/csv') {
    const sheet = await catalogSheetId(env.DB, (await loadSettings(env.DB)).sheet_id);
    if (!sheet) throw new BadRequest('ยังไม่ได้ใส่ลิงก์ Google Sheet SKU+Price ของแคตตาล็อก');
    return sheetCsv(sheet, url.searchParams.get('gid') ?? '');
  }
  if (method === 'POST' && path === '/api/catalog/sync') {
    const s = validateSync(await body());
    const result = await applySync(env.DB, s, user);
    if (s.done) await audit(env.DB, user, 'catalog.sync', s.tab, { skus: s.done.skus });
    return json(result);
  }
  // Product pictures: multipart upload (thumb + full, resized in the browser) or a link; key = tab|spu.
  if (method === 'GET' && path === '/api/catalog/image') {
    return imageResponse(env.DB, url.searchParams.get('key') ?? '', url.searchParams.get('size') === 'full' ? 'full' : 'thumb');
  }
  if (method === 'GET' && path === '/api/catalog/image-proxy') return proxyImage(url.searchParams.get('url') ?? '');
  if (method === 'POST' && path === '/api/catalog/image') {
    const isForm = (req.headers.get('Content-Type') ?? '').includes('multipart/form-data');
    const image = isForm
      ? await saveUploadedImage(env.DB, await req.formData().catch(() => { throw new BadRequest('อ่านไฟล์ไม่ได้'); }), user)
      : await saveImageLink(env.DB, await body(), user);
    await audit(env.DB, user, 'catalog.image', image.key, { uploaded: image.uploaded, bytes: image.bytes, url: image.url });
    return json({ image });
  }
  if (method === 'DELETE' && path === '/api/catalog/image') {
    const { key } = imageKey(url.searchParams.get('tab'), url.searchParams.get('spu'));
    if (!(await deleteImage(env.DB, key))) return json({ error: 'ไม่พบรูปที่เพิ่มไว้' }, 404);
    await audit(env.DB, user, 'catalog.image.delete', key, {});
    return json({ ok: true });
  }
  if (method === 'PUT' && path === '/api/catalog/alias') {
    const input = await body();
    const saved = await saveAlias(env.DB, input, user);
    await audit(env.DB, user, saved ? 'catalog.alias' : 'catalog.alias.delete', String(input?.alias ?? ''), saved ?? {});
    return json({ alias: saved });
  }
  if (method === 'PUT' && path === '/api/catalog/label') {
    const saved = await saveLabels(env.DB, await body(), user);
    await audit(env.DB, user, 'catalog.label', saved.map((s) => `${s.key}=${s.label}`).join(',') || 'clear', {});
    return json({ labels: saved });
  }
  if (method === 'PUT' && path === '/api/catalog/sell-price') {
    const saved = await savePrices(env.DB, await body(), user, 'catalog_sell_prices');
    await audit(env.DB, user, 'catalog.sell_price', saved.map((s) => `${s.key}=${s.price}`).join(',') || 'clear', {});
    return json({ prices: saved });
  }
  if (method === 'PUT' && path === '/api/catalog/price') {
    const saved = await savePrices(env.DB, await body(), user);
    await audit(env.DB, user, 'catalog.price', saved.map((s) => `${s.key}=${s.price}`).join(',') || 'clear', {});
    return json({ prices: saved });
  }
  if (method === 'PUT' && path === '/api/catalog/supplier') {
    const saved = await saveSuppliers(env.DB, await body(), user);
    await audit(env.DB, user, 'catalog.supplier', saved.map((s) => s.key).join(',') || 'clear', { shops: [...new Set(saved.map((s) => s.shop))] });
    return json({ suppliers: saved });
  }
  if (method === 'PUT' && path === '/api/catalog/supplier-sizes') {
    const items = validateSizeSuppliers(await body());
    const saved = await saveSizeSuppliers(env.DB, items, user);
    await audit(env.DB, user, 'catalog.supplier_size', items.map((i) => `${i.tab}|${i.spu}`).join(','), { shops: [...new Set(saved.map((s) => s.shop))] });
    return json({ supplier_sizes: saved });
  }

  // ---- units sold per day (/catalog/sales) ----
  if (method === 'GET' && path === '/api/sales') {
    const { from, to } = parseRange(url.searchParams.get('from'), url.searchParams.get('to'));
    return json(await salesData(env.DB, from, to));
  }

  // ---- profit (/catalog/profit): marketplace money files + Page365 + Meta spend ----
  if (method === 'GET' && path === '/api/profit') {
    const { from, to } = parseRange(url.searchParams.get('from'), url.searchParams.get('to'));
    const settings = await loadSettings(env.DB);
    return json(await profitData(env.DB, from, to, settings.order_fees, () => dailySpend(env, from, to), (a, b) => secondPageSpend(env, a, b)));
  }
  if (path === '/api/ops-digest' && (method === 'GET' || method === 'POST')) {
    const d = url.searchParams.get('date');
    const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : bkkDate(1);
    // POST (owners/admins) posts it to #report now; GET only previews.
    if (method === 'POST') return json({ sent: await opsReport(env, date), date });
    const facts = await opsFacts(env.DB, date);
    return json({ text: opsText(facts), facts });
  }
  if (method === 'GET' && path === '/api/mp-import-maps') return json({ maps: await listImportMaps(env.DB) });
  if (method === 'PUT' && path === '/api/mp-import-map') {
    await saveImportMap(env.DB, await body(), user);
    return json({ ok: true });
  }
  if (method === 'PUT' && path === '/api/mp-orders') {
    const { file, orders } = validateMpOrders(await body());
    const saved = await saveMpOrders(env.DB, file, orders, user);
    await audit(env.DB, user, 'mp_orders.upload', file, { orders: saved, platforms: [...new Set(orders.map((o) => o.platform))] });
    return json({ saved });
  }

  // ---- order sheets (/catalog/orders) ----
  // ---- stock (/catalog/stock): พี่เปีย (cut by the order sheets) and GoSell (cut after a GoSell file) ----
  if (method === 'GET' && path === '/api/stock') return json(await stockData(env.DB));
  if (method === 'POST' && path === '/api/stock/moves') {
    const m = validateMoves(await body());
    if (m.kind === 'open' && role !== 'owner' && role !== 'admin') throw new BadRequest('ตั้งยอดเริ่มได้เฉพาะเจ้าของและผู้ดูแล');
    const saved = await saveMoves(env.DB, m, user);
    await audit(env.DB, user, `stock.${m.kind}`, m.loc, { date: m.date, note: m.note, items: m.items });
    return json({ saved });
  }
  if (method === 'DELETE' && path === '/api/stock/moves') {
    const id = Number(url.searchParams.get('id'));
    if (!(await deleteMove(env.DB, id))) return json({ error: 'ลบได้เฉพาะของเข้า ปรับยอด และยอดเริ่ม' }, 404);
    await audit(env.DB, user, 'stock.delete', String(id), {});
    return json({ ok: true });
  }
  if (method === 'GET' && path === '/api/stock/returns') return json({ returns: await listReturns(env.DB) });
  if (method === 'POST' && path === '/api/stock/returns') {
    const r = await addReturns(env.DB, validateReturns(await body()), user);
    await audit(env.DB, user, 'stock.return.scan', '', { added: r.added, repeated: r.repeated.length });
    return json(r);
  }
  if (method === 'POST' && path === '/api/stock/returns/scan') {
    const b = await body();
    const fb = typeof b?.fb === 'string' ? parseFacebookReturn(b.fb) : null;
    if (typeof b?.fb === 'string' && !fb) throw new BadRequest('พิมพ์เลขคำสั่งซื้อ เช่น 32594, 32594 1071-BB-CR-44 หรือ 32594 1071-BB-CR-44 x1');
    const r = fb ? await scanFacebookReturn(env.DB, fb.order, fb.sku, user, fb.qty) : await scanReturn(env.DB, String(b?.hash ?? ''), String(b?.tail ?? ''), user);
    if (r.status === 'added') await audit(env.DB, user, 'stock.return.scan', '', { added: r.items.length });
    return json(r);
  }
  if (method === 'POST' && path === '/api/stock/returns/decide') {
    const b = await body();
    const id = Number(b?.id);
    if (!(await decideReturn(env.DB, id, b?.approve === true, user))) return json({ error: 'รายการนี้ตัดสินไปแล้วหรือไม่มี' }, 404);
    await audit(env.DB, user, b?.approve === true ? 'stock.return.approve' : 'stock.return.reject', String(id), {});
    return json({ ok: true });
  }
  if (method === 'GET' && path === '/api/stock/sheet-returns') {
    return json({
      returns: await listSheetReturns(env.DB),
      can_write: !!env.GOOGLE_SA_KEY,
      sa_email: serviceEmail(env.GOOGLE_SA_KEY),
    });
  }
  if (method === 'POST' && path === '/api/stock/sheet-returns/sync') {
    const r = await syncSheetReturns(env.DB, user);
    await audit(env.DB, user, 'stock.sheet_return.sync', '', r);
    return json(r);
  }
  if (method === 'POST' && path === '/api/stock/sheet-returns/decide') {
    const b = await body();
    const ids = (Array.isArray(b?.ids) ? b.ids : [b?.id]).map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0);
    if (!ids.length) throw new BadRequest('เลือกรายการก่อน');
    if (b?.approve === true) {
      const r = await confirmAndWrite(env.DB, env, ids, user);
      await audit(env.DB, user, 'stock.sheet_return.approve', ids.join(','), { ok: r.decided.ok, sheet_ok: r.sheet.ok, sheet_errors: r.sheet.errors.length });
      return json(r);
    }
    const r = await decideSheetReturns(env.DB, ids, false, user);
    await audit(env.DB, user, 'stock.sheet_return.reject', ids.join(','), { ok: r.ok });
    return json({ decided: r, sheet: { ok: 0, errors: [] } });
  }
  if (method === 'POST' && path === '/api/stock/sheet-returns/sheet') {
    const b = await body();
    const id = Number(b?.id);
    const r = await syncSheetStatus(env.DB, env, [id], user);
    if (!r.ok) return json({ error: r.errors[0]?.error ?? 'เขียนชีตได้หลังยืนยันแล้วเท่านั้น' }, 400);
    await audit(env.DB, user, 'stock.sheet_return.sheet', String(id), {});
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/api/stock/items') {
    const input = await body();
    const sizes = await addStockCode(env.DB, input?.loc, input?.code);
    await audit(env.DB, user, 'stock.item.add', String(input?.loc), { code: input?.code, sizes });
    return json({ sizes });
  }
  if (method === 'DELETE' && path === '/api/stock/items') {
    const loc = url.searchParams.get('loc'), code = url.searchParams.get('code') ?? '';
    const n = await removeStockCode(env.DB, loc, code);
    if (!n) return json({ error: 'ไม่พบรหัสนี้ในสต็อก' }, 404);
    await audit(env.DB, user, 'stock.item.remove', String(loc), { code, skus: n });
    return json({ removed: n });
  }
  if (method === 'POST' && path === '/api/stock/gosell') {
    const input = await body();
    const r = await gosellCut(env.DB, input, user);
    if (!input?.dry) await audit(env.DB, user, 'stock.gosell', String(input?.file ?? ''), r);
    return json(r);
  }

  if (method === 'GET' && path === '/api/purchase') return json({ uploads: await listPurchases(env.DB) });
  if (method === 'GET' && path === '/api/purchase/lines') {
    const id = url.searchParams.get('id') ?? '';
    const [lines, extra] = await Promise.all([purchaseLines(env.DB, id), purchaseExtra(env.DB, id)]);
    return json({ lines, extra });
  }
  if (method === 'PUT' && path === '/api/purchase') {
    const upload = await savePurchase(env.DB, validatePurchase(await body()), user);
    await syncRoundStock(env.DB, upload.id, user);
    await audit(env.DB, user, 'purchase.save', upload.id, { pieces: upload.pieces, review: upload.review, file: upload.file });
    return json({ upload });
  }
  if (method === 'PUT' && path === '/api/purchase/missing') {
    const m = validateMissing(await body());
    const result = await setMissing(env.DB, m);
    await syncRoundStock(env.DB, m.id, user);
    await audit(env.DB, user, 'purchase.missing', m.id, { items: m.items.slice(0, 50), total: result.missing });
    return json(result);
  }
  if (method === 'GET' && path === '/api/purchase/find') {
    const terms = orderTerms(url.searchParams.get('q') ?? '');
    return json({ terms, rows: await findOrders(env.DB, terms) });
  }
  if (method === 'GET' && path === '/api/purchase/ledger') {
    const id = url.searchParams.get('id') ?? undefined;
    const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 60) || 60, 1), 366);
    const since = new Date(Date.now() + 7 * 3600_000 - days * 86400_000).toISOString().slice(0, 10);
    return json({ since, rows: await ledger(env.DB, since, id) });
  }
  if (method === 'PUT' && path === '/api/purchase/payments') {
    const p = validatePayments(await body());
    await savePayments(env.DB, p, user);
    await audit(env.DB, user, 'purchase.payment', p.id, { items: p.items });
    return json({ ok: true });
  }
  if (method === 'DELETE' && path === '/api/purchase') {
    const id = url.searchParams.get('id') ?? '';
    if (!(await deletePurchase(env.DB, id))) return json({ error: 'ไม่พบใบสั่งนี้' }, 404);
    await syncRoundStock(env.DB, id, user);
    await audit(env.DB, user, 'purchase.delete', id, {});
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/api/catalog/web') {
    const rows = await createWebSkus(env.DB, await body(), user);
    await audit(env.DB, user, 'catalog.web.create', rows.map((r) => r.sku).join(','), { tab: rows[0]?.tab, count: rows.length });
    return json({ rows });
  }
  if ((method === 'PUT' || method === 'DELETE') && path === '/api/catalog/web') {
    // SKU in the query: they may contain "/".
    const sku = url.searchParams.get('sku') ?? '';
    if (method === 'DELETE') {
      if (!(await deleteWebSku(env.DB, sku))) return json({ error: 'ไม่พบ SKU นี้' }, 404);
      await audit(env.DB, user, 'catalog.web.delete', sku, {});
      return json({ ok: true });
    }
    const row = await updateWebSku(env.DB, sku, await body());
    await audit(env.DB, user, 'catalog.web.update', sku, row);
    return json({ row });
  }

  // ---- costs ----
  // Costs typed into the dashboard (tab WEB). The code goes in the body/query: codes like "801/1" contain slashes.
  if (method === 'POST' && path === '/api/costs') {
    const c = validateWebCost(await body());
    const before = (await loadCostRows(env.DB)).find((x) => x.tab === WEB_TAB && x.code === c.code) ?? null;
    await saveWebCost(env.DB, c);
    await audit(env.DB, user, before ? 'cost.update' : 'cost.create', `${WEB_TAB}:${c.code}`, { name: c.name, before, after: c });
    return json({ ok: true });
  }
  if (method === 'DELETE' && path === '/api/costs') {
    const code = url.searchParams.get('code') ?? '';
    if (!(await deleteWebCost(env.DB, code))) return json({ error: 'ไม่พบต้นทุนนี้' }, 404);
    await audit(env.DB, user, 'cost.delete', `${WEB_TAB}:${code}`, { name: code });
    return json({ ok: true });
  }
  if (method === 'GET' && path === '/api/costs') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const costs = await loadCostRows(env.DB);
    const tab = url.searchParams.get('tab');
    if (tab) return json({ total: costs.length, results: await withCatalogCost(env.DB, costs.filter((c) => c.tab === tab).sort((a, b) => a.code.localeCompare(b.code))) });
    const suggest = url.searchParams.get('suggest');
    const hits = suggest
      ? suggestProducts(suggest, costs, 12)
      : costs.filter((c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)).slice(0, 40);
    // Typed costs first, then catalog codes (PK · 200 …) so a product line can link the catalog directly.
    const catalog = q && !suggest ? await searchCatalogCodes(env.DB, url.searchParams.get('q') ?? '') : [];
    return json({ total: costs.length, results: [...await withCatalogCost(env.DB, hits), ...catalog] });
  }
  if (method === 'POST' && path === '/api/costs/sync') {
    // One tab per request from the dashboard: Google is slow on this workbook, and short requests show progress.
    const settings = await loadSettings(env.DB);
    if (!settings.sheet_id) throw new BadRequest('ใส่ Google Sheet ID ในหน้าตั้งค่าก่อน');
    const tab = url.searchParams.get('tab');
    if (tab && !settings.sheet_tabs.includes(tab)) throw new BadRequest(`แท็บ ${tab} ไม่อยู่ในรายการที่ตั้งไว้`);
    const result = await syncCosts(env.DB, settings, tab ? [tab] : settings.sheet_tabs);
    await audit(env.DB, user, 'costs.sync', tab ?? 'all', result);
    return json(result);
  }

  // ---- automation ----
  if (method === 'POST' && path === '/api/run') {
    const input = await body();
    const report = await runAutomation(env, metaFor(env), { trigger: `manual:${user}`, dryRun: input?.dry_run !== false });
    return json(report);
  }
  if (method === 'GET' && path === '/api/runs') return json(await listRuns(env.DB));
  if (method === 'GET' && path === '/api/audit') return json(await listAudit(env.DB));

  if (path === '/api/settings') {
    const current = await loadSettings(env.DB);
    if (method === 'GET') return json(current);
    if (method === 'PUT') {
      const next = validateSettings(await body(), current);
      await saveSettings(env.DB, next);
      await audit(env.DB, user, 'settings.update', 'settings', { before: current, after: next });
      return json(next);
    }
  }

  return json({ error: 'ไม่พบ endpoint' }, 404);
}

// ---- Meta data for the dashboard ----

async function metaData(env: Env, fresh = false): Promise<{ meta: MetaLike; data: MetaData }> {
  const meta = metaFor(env);
  try {
    return { meta, data: await loadMetaData(env.DB, meta, fresh) };
  } catch (err) {
    throw new BadRequest(err instanceof MetaCacheError ? err.message : friendlyMetaError(err));
  }
}

/** Fresh copies of the cached entities with metrics for the given windows attached. */
async function withMetrics(data: MetaData, calls: (readonly [Level, Window])[]): Promise<Entity[]> {
  const entities: Entity[] = data.entities.map((e) => ({ ...e, metrics: {} }));
  const results = await Promise.all(calls.map(([level, w]) => data.insights(level, w).catch((err) => {
    throw new BadRequest(err instanceof MetaCacheError ? err.message : friendlyMetaError(err));
  })));
  calls.forEach(([level, w], i) => {
    // A campaign with no row simply had no delivery (zero); an ad set without a row shows "–".
    for (const e of entities) if (e.level === level) e.metrics[w] = results[i].get(e.id) ?? (level === 'campaign' ? zeroMetrics() : undefined);
  });
  return entities;
}

async function overview(env: Env, window: Window, fresh: boolean) {
  const [{ meta, data }, sections, stages, campaignSettings, costs, settings, runs] = await Promise.all([
    metaData(env, fresh), loadSections(env.DB), loadStages(env.DB), loadCampaignSettings(env.DB), loadCosts(env.DB), loadSettings(env.DB), lastRun(env.DB),
  ]);
  const windows = [...new Set<Window>([window, ECONOMICS_WINDOW])];
  // Meta insights, stored hourly purchases and the real Page365 orders don't depend on each other: fetch together.
  const actualDates = window === 'today' ? [] : windowDates(window);
  const [ccRaw, entities, tx, uploads, actualOrders, adj] = await Promise.all([
    loadCampaignCosts(env.DB).then((r) => r.costs),
    withMetrics(data, [...windows.map((w) => ['campaign', w] as const), ['adset', window] as const]),
    // Order-by-order costing from stored hourly purchases (today's come live).
    txContext(env, data, window),
    loadUploads(env.DB, actualDates),
    loadOrders(env.DB, actualDates),
    loadAdjustments(env.DB, windowDates(window)),
  ]);
  // Known-wrong purchases (meta_adjustments) come off the viewed window's Meta figures before anything is shown.
  const adjusted = adjustCampaignMetrics(entities, window, windowDates(window), adj);
  const campaignCosts = new CampaignCostIndex(ccRaw);
  const tiersOf = makeTierResolver({ entities, sections, campaignSettings, costs, cod: codOf(settings), campaignCosts: ccRaw });
  const snapshot = meta instanceof MockMeta ? await meta.snapshotInfo() : null;
  const sectionOf = sectionMap(entities, sections, campaignSettings);
  const totals = sectionTotals(entities, sectionOf, window);
  // Break-even the same way the engine computes it (7-day), profit over the window being viewed.
  const totals7 = sectionTotals(entities, sectionOf, ECONOMICS_WINDOW);
  const zero = { spend: 0, purchases: 0, purchase_value: 0, impressions: 0, clicks: 0 };
  const econ = new Map<string, { be: Economics; window: Economics }>(sections.map((s) => [s.id, {
    be: economics(s, costs, totals7.get(s.id) ?? zero, codOf(settings)),
    window: economics(s, costs, totals.get(s.id) ?? zero, codOf(settings)),
  }]));
  const adsetsOf = (id: string) => entities.filter((e) => e.level === 'adset' && e.campaign_id === id);
  const view = (e: Entity) => ({ id: e.id, name: e.name, status: e.status, daily_budget: e.daily_budget, metrics: finite(e.metrics[window]) });
  const beOf = (e: Economics) => (e.breakeven_roas !== null && Number.isFinite(e.breakeven_roas) ? e.breakeven_roas : null);

  // Meta returns every campaign ever made (hundreds of long-paused ones). Show those that matter now:
  // running, spent in the viewed or 7-day window, or placed in a stage by the user.
  const relevant = (c: Entity) =>
    c.status === 'ACTIVE' || windows.some((w) => (c.metrics[w]?.spend ?? 0) > 0) || Boolean(campaignSettings.get(c.id)?.stage_id);
  const campaigns = entities.filter((e) => e.level === 'campaign' && relevant(e)).map((c) => {
    const setting = campaignSettings.get(c.id);
    const sectionId = sectionOf.get(c.id) ?? DEFAULT_SECTION_ID;
    const section = sections.find((s) => s.id === sectionId);
    // Priced with the promos in this campaign's own name (falls back to the product's prices).
    const ce = section ? campaignEconomics(section, costs, totals7.get(sectionId) ?? zero, codOf(settings), c.name) : null;
    const m = c.metrics[window];
    const range = ce && m ? profitRange(ce, section!.extra_cost_per_order, m, codOf(settings)) : null;
    // A campaign listed in the team's sheet sells its promos there, costed with the product's catalog ทุน + fees.
    const found = campaignCosts.find(c.name);
    const priced = tiersOf(c.id, c.name);
    const sheet = found && priced.source === 'sheet' && priced.tiers.length ? { name: found.cost.name, tiers: priced.tiers } : null;
    const te = sheet ? tierEconomics(sheet.tiers, m) : null;
    const t = m && m.purchase_value > 0 ? txCosting(tx.hours.get(c.id), tiersOf(c.id, c.name).tiers, codOf(settings).fee, tx.days) : null;
    const txProfit = t && m ? m.purchase_value * (1 - t.cost_ratio) - m.spend : null;
    return {
      ...view(c),
      section_id: sectionId,
      pinned: Boolean(setting?.section_id),
      stage_id: setting?.stage_id ?? null,
      stage_since: setting?.stage_since ?? null,
      mode: setting?.mode ?? 'stage',
      rules: setting?.rules ?? null,
      breakeven_roas: te ? finiteOrNull(te.breakeven_roas) : ce ? beOf(ce) : null,
      /** Where the cost comes from: the per-campaign sheet, the product line, or nowhere */
      cost_source: te ? 'sheet' : ce?.cost_per_unit != null ? 'product' : null,
      cost_tiers: sheet?.tiers ?? null,
      /** Which sheet block was used, and whether by exact name or the same name with another budget/version */
      cost_sheet_name: sheet?.name ?? null,
      cost_match: found?.match ?? null,
      cost_exact: te?.exact ?? false,
      /** Promo prices read from the campaign name */
      name_tiers: ce?.name_tiers ?? [],
      /** Selling price per piece used for this campaign, low–high */
      price_per_unit_min: te ? te.price_per_unit_min : (ce?.price_per_unit_min ?? null),
      price_per_unit_max: te ? te.price_per_unit_max : (ce?.price_per_unit_max ?? null),
      /** Conservative (most pieces at the cheapest promo price) and best case */
      profit: txProfit ?? (te ? te.profit_low : range ? range.low : null),
      profit_high: txProfit ?? (te ? te.profit_high : range ? range.high : null),
      units_low: t && m ? m.purchase_value * t.units_per_baht : te ? te.units_low : range ? range.units_low : null,
      units_high: t && m ? m.purchase_value * t.units_per_baht : te ? te.units_high : range ? range.units_high : null,
      /** orders = costed order by order from hourly purchases; estimate = from daily totals */
      cost_method: t ? 'orders' : 'estimate',
      tx: t ? { match_rate: t.match_rate, orders: t.orders, matched: t.matched, days: t.days, window_days: tx.windowDays } : null,
      /** meta = estimated from Meta's tagged purchases; page365 = the real orders credited to this campaign */
      profit_source: 'meta' as 'meta' | 'page365',
      actual_orders: null as number | null,
      actual_revenue: null as number | null,
      adsets: adsetsOf(c.id).map(view),
    };
  });

  // Real orders (Page365 uploads) for the days in this window: the KPI card prefers these over the Meta estimate.
  // The whole shop (both pages, both ad accounts); campaign rows below only ever get main-page orders.
  let actual: null | ({ dates: number; covered: number } & ShopTotals & { by_page: Record<ShopPage, ShopTotals> | null }) = null;
  if (actualDates.length) {
    const covered = actualDates.filter((d) => uploads.has(d));
    if (covered.length) {
      const os = actualOrders.filter((o) => covered.includes(o.date));
      // Every day uploaded: the window's campaign spend is the ad cost (no extra Meta call). Otherwise only the uploaded days' spend.
      let ads: number | null;
      if (covered.length === actualDates.length) {
        ads = entities.filter((e) => e.level === 'campaign').reduce((n, e) => n + (e.metrics[window]?.spend ?? 0), 0);
      } else {
        // Daily spend only for the span of uploaded days, not the whole window (a long window is many Meta pages).
        const span = `range:${covered[0]}:${covered[covered.length - 1]}` as Window;
        const daily = await data.dailyAll(span).catch(() => [] as Awaited<ReturnType<typeof data.dailyAll>>);
        ads = daily.length ? daily.filter((d) => covered.includes(d.date)).reduce((n, d) => n + d.spend, 0) : null;
      }
      const [split, second] = await splitSpend(env, covered[0], covered[covered.length - 1]);
      actual = { dates: actualDates.length, covered: covered.length, ...shopTotals(os, settings.order_fees, ads ?? 0, second, covered, split), by_page: pageTotals(os, settings.order_fees, ads ?? 0, second, covered, split) };
      if (ads === null) actual = null; // no daily spend to set against: keep the estimate rather than a half number
    }
  }

  // Every day of the window uploaded: each campaign's profit is the Page365 orders credited to it − their Page365 cost and
  // fees − the campaign's spend, not Meta's tags (Benz 2026-10-27: on 26 Oct Meta tagged 257 orders, Page365 had 109).
  // Orders no campaign fits ("ไม่ทราบแอด") stay out of the campaign rows; they are in the real KPI card.
  if (actual && actual.covered === actual.dates) {
    const real = actualByCampaign(actualOrders.filter((o) => isMain(o) && uploads.has(o.date)), settings.order_fees);
    for (const c of campaigns) {
      const r = real.get(c.id) ?? { orders: 0, revenue: 0, cost: 0, fees: 0, units: 0 };
      const p = r.revenue - r.cost - r.fees - (c.metrics?.spend ?? 0);
      Object.assign(c, { profit: p, profit_high: p, units_low: r.units, units_high: r.units, profit_source: 'page365', actual_orders: r.orders, actual_revenue: r.revenue });
    }
  }

  return {
    account: data.account,
    window,
    actual,
    /** Set when showing a Claude-pulled snapshot: read-only, limited windows. */
    snapshot,
    meta_fetched_at: data.fetchedAt(),
    meta_warning: data.warning(),
    /** Taken off Meta's figures for this window (meta_adjustments): known-wrong purchases */
    adjusted,
    settings: { dry_run: settings.dry_run, kill_switch: settings.kill_switch, guardrails: settings.guardrails, cod_share_pct: settings.cod_share_pct, cod_fee: settings.cod_fee, cod: codOf(settings) },
    costs_loaded: costs.length,
    last_run: runs[0] ? { run_at: runs[0].run_at, summary: runs[0].summary, dry_run: runs[0].dry_run } : null,
    stages,
    sections: sections.map((s) => {
      const e = econ.get(s.id)!;
      return {
        ...s,
        totals: totals.get(s.id) ?? zero,
        economics: { ...e.window, breakeven_roas: beOf(e.be), breakeven_best: e.be.breakeven_best !== null && Number.isFinite(e.be.breakeven_best) ? e.be.breakeven_best : null, never_profitable: e.be.breakeven_roas === Infinity },
        campaign_count: campaigns.filter((c) => c.section_id === s.id).length,
      };
    }),
    campaigns,
  };
}

const MAX_BULK = 25;

function bulkItems(input: unknown): { id: string; name: string }[] {
  if (!Array.isArray(input) || input.length === 0) throw new BadRequest('ยังไม่ได้เลือกแคมเปญ');
  if (input.length > MAX_BULK) throw new BadRequest(`เลือกได้ครั้งละไม่เกิน ${MAX_BULK} แคมเปญ`);
  return input.map((x: any) => {
    const id = String(x?.id ?? '');
    if (!/^\d+$/.test(id)) throw new BadRequest('รหัสแคมเปญไม่ถูกต้อง');
    return { id, name: String(x?.name ?? '').slice(0, 200) };
  });
}

/** Stored cost rows (typed cost kept as is, for editing) plus the catalog ทุน the ads pages use instead, when found. */
async function withCatalogCost(db: D1Database, rows: CostRow[]) {
  const unit = await loadUnitCosts(db, rows);
  return rows.map((r, i) => ({ ...r, catalog_cost: unit[i].cost_from === 'catalog' ? unit[i].avg_cost : null, catalog_codes: unit[i].catalog_codes ?? [] }));
}

/** Product break-even per campaign, from 7-day numbers (same as the engine). */
function breakevens(entities: Entity[], sections: Section[], settings: Map<string, CampaignSetting>, costs: CostRow[], cod: Cod, campaignCosts: Map<string, CampaignCost>): Map<string, number | null> {
  const tiersOf = makeTierResolver({ entities, sections, campaignSettings: settings, costs, cod, campaignCosts });
  const sectionOf = sectionMap(entities, sections, settings);
  const totals = sectionTotals(entities, sectionOf, ECONOMICS_WINDOW);
  const zero = { spend: 0, purchases: 0, purchase_value: 0 };
  const out = new Map<string, number | null>();
  for (const c of entities) {
    if (c.level !== 'campaign') continue;
    const section = sections.find((s) => s.id === (sectionOf.get(c.id) ?? DEFAULT_SECTION_ID));
    const t = tiersOf(c.id, c.name);
    const r = t.source === 'sheet' && t.tiers.length ? tierEconomics(t.tiers, undefined).breakeven_roas : section ? campaignEconomics(section, costs, totals.get(section.id) ?? zero, cod, c.name).breakeven_roas : null;
    out.set(c.id, r !== null && Number.isFinite(r) ? r : null);
  }
  return out;
}

/** Side-by-side numbers for one campaign: yesterday, 3, 7 and 30 days, each with product cost and profit. */
const STAT_WINDOWS: Window[] = ['yesterday', 'last_3d', 'last_7d', 'last_30d'];

async function campaignStats(env: Env, id: string) {
  const [{ data }, sections, campaignSettings, costs, settings] = await Promise.all([
    metaData(env), loadSections(env.DB), loadCampaignSettings(env.DB), loadCosts(env.DB), loadSettings(env.DB),
  ]);
  const windows = [...new Set<Window>([...STAT_WINDOWS, ECONOMICS_WINDOW])];
  const entities = await withMetrics(data, windows.map((w) => ['campaign', w] as const));
  const c = entities.find((e) => e.level === 'campaign' && e.id === id);
  if (!c) throw new BadRequest('ไม่พบแคมเปญ');
  const cod = codOf(settings);
  const sectionOf = sectionMap(entities, sections, campaignSettings);
  const section = sections.find((s) => s.id === (sectionOf.get(id) ?? DEFAULT_SECTION_ID));
  const totals7 = sectionTotals(entities, sectionOf, ECONOMICS_WINDOW);
  const econ = section ? campaignEconomics(section, costs, totals7.get(section.id) ?? { spend: 0, purchases: 0, purchase_value: 0 }, cod, c.name) : null;
  const priced = makeTierResolver({ entities, sections, campaignSettings, costs, cod, campaignCosts: (await loadCampaignCosts(env.DB)).costs })(c.id, c.name);
  const tiers = priced.tiers;
  const sheet = priced.source === 'sheet' && tiers.length ? { tiers } : null;
  const be = sheet ? tierEconomics(sheet.tiers, undefined).breakeven_roas : econ?.breakeven_roas;
  const txs = new Map(await Promise.all(STAT_WINDOWS.map(async (w) => [w, await txContext(env, data, w)] as const)));
  return {
    breakeven_roas: finiteOrNull(be),
    cost_source: sheet ? 'sheet' : econ?.cost_per_unit != null ? 'product' : null,
    windows: STAT_WINDOWS.map((w) => {
      const m = c.metrics[w];
      const ctx = txs.get(w)!;
      const t = m && m.purchase_value > 0 ? txCosting(ctx.hours.get(c.id), tiers, cod.fee, ctx.days) : null;
      if (t && m) {
        const p = m.purchase_value * (1 - t.cost_ratio) - m.spend, u = m.purchase_value * t.units_per_baht;
        return { window: w, metrics: finite(m), profit_low: p, profit_high: p, units_low: u, units_high: u, method: 'orders', match_rate: t.match_rate };
      }
      if (sheet) {
        const te = tierEconomics(sheet.tiers, m);
        return { window: w, metrics: finite(m), profit_low: te.profit_low, profit_high: te.profit_high, units_low: te.units_low, units_high: te.units_high, method: 'estimate' };
      }
      const r = econ && m ? profitRange(econ, section!.extra_cost_per_order, m, cod) : null;
      return {
        window: w,
        metrics: finite(m),
        profit_low: r?.low ?? null, profit_high: r?.high ?? null,
        units_low: r?.units_low ?? null, units_high: r?.units_high ?? null,
        method: 'estimate',
      };
    }),
    meta_fetched_at: data.fetchedAt(),
  };
}

/** Every campaign × day in the window, each with its product cost and profit worked out step by step. */
async function salesReport(env: Env, window: Window) {
  const [{ data }, sections, campaignSettings, costs, settings, cc] = await Promise.all([
    metaData(env), loadSections(env.DB), loadCampaignSettings(env.DB), loadCosts(env.DB), loadSettings(env.DB), loadCampaignCosts(env.DB),
  ]);
  const [entities, days] = await Promise.all([
    withMetrics(data, [['campaign', ECONOMICS_WINDOW]]),
    data.dailyAll(window).catch((err) => { throw new BadRequest(err instanceof MetaCacheError ? err.message : friendlyMetaError(err)); }),
  ]);
  const cod = codOf(settings);
  const sectionOf = sectionMap(entities, sections, campaignSettings);
  const totals7 = sectionTotals(entities, sectionOf, ECONOMICS_WINDOW);
  const zero = { spend: 0, purchases: 0, purchase_value: 0 };
  const byId = new Map(entities.filter((e) => e.level === 'campaign').map((e) => [e.id, e]));
  const tiersOf = makeTierResolver({ entities, sections, campaignSettings, costs, cod, campaignCosts: cc.costs });
  const sourceCache = new Map<string, Parameters<typeof explainDay>[2]>();
  const sourceOf = (id: string, name: string): Parameters<typeof explainDay>[2] => {
    if (sourceCache.has(id)) return sourceCache.get(id)!;
    let src: Parameters<typeof explainDay>[2];
    const priced = tiersOf(id, name);
    if (priced.source === 'sheet' && priced.tiers.length) src = { kind: 'sheet', sheet_name: priced.label, tiers: priced.tiers };
    else {
      const section = sections.find((s) => s.id === (sectionOf.get(id) ?? DEFAULT_SECTION_ID));
      if (!section || section.id === DEFAULT_SECTION_ID && !section.products.length) src = { kind: 'none', reason: 'ไม่มีในชีตต้นทุน และยังไม่ผูกสินค้า' };
      else src = { kind: 'product', product: section.name, econ: campaignEconomics(section, costs, totals7.get(section.id) ?? zero, cod, name), extra: section.extra_cost_per_order, cod };
    }
    sourceCache.set(id, src);
    return src;
  };
  const reportDates = [...windowDates(window), bkkDate(0)];
  const [{ byCampaign: hoursBy, stored }, uploads] = await Promise.all([loadConversionHours(env.DB, windowDates(window)), loadUploads(env.DB, reportDates)]);
  const uploadedDates = [...uploads.keys()];
  const actual = new Map<string, ReturnType<typeof actualByCampaign>>();
  // Bills of the other pages, so a day adds up to the shop's total (the profit page's number).
  const others = new Map<string, Map<ShopPage, ReturnType<typeof actualByCampaign>>>();
  const [split, second] = uploadedDates.length ? await splitSpend(env, [...uploadedDates].sort()[0], [...uploadedDates].sort().at(-1)!) : [null, null];
  if (uploadedDates.length) {
    const every = await loadOrders(env.DB, uploadedDates), all = every.filter(isMain);
    if (split?.on) for (const d of uploadedDates) if (d >= split.since) {
      others.set(d, new Map((['second', 'unknown'] as const).map((p) => [p, actualByCampaign(every.filter((o) => o.date === d && o.page === p), settings.order_fees)])));
    }
    for (const d of uploadedDates) actual.set(d, actualByCampaign(all.filter((o) => o.date === d), settings.order_fees));
  }
  const covered = new Set<string>();
  const rows = days
    .filter((d) => d.spend > 0 || d.purchases > 0 || d.purchase_value > 0)
    .map((d) => {
      const c = byId.get(d.campaign_id);
      const name = c?.name ?? d.campaign_id;
      const base = { date: d.date, campaign_id: d.campaign_id, name, stage_id: campaignSettings.get(d.campaign_id)?.stage_id ?? null };
      // Real orders from Page365 for that day, credited to this campaign.
      const a = actual.get(d.date)?.get(d.campaign_id);
      if (a) { covered.add(`${d.date}|${d.campaign_id}`); return explainActual(base, d, a); }
      if (actual.has(d.date)) {
        // Uploaded day but nothing credited here: no real order for this campaign, so its ad spend is a plain loss.
        return explainActual(base, d, { orders: 0, revenue: 0, goods: 0, shipping: 0, cost: 0, fees: 0, units: 0, customer: 0, exact: 0, approx: 0, cost_known: 1 });
      }
      // That day's tagged purchases, order by order, when they are stored.
      if (stored.has(d.date) && d.purchase_value > 0) {
        const t = tiersOf(d.campaign_id, name);
        const tx = txCosting(hoursBy.get(d.campaign_id)?.filter((h) => h.date === d.date), t.tiers, cod.fee, 1);
        if (tx) return explainOrders(base, d, tx, t.tiers, t.source === 'sheet' ? `ชีต "${t.label}"` : `สินค้า "${t.label}"`);
      }
      return explainDay(base, d, sourceOf(d.campaign_id, name));
    });
  // Uploaded days: campaigns with real orders but no Meta row, and orders no campaign could be found for.
  for (const [date, by] of actual) {
    for (const [cid, a] of by) {
      if (cid !== null && covered.has(`${date}|${cid}`)) continue;
      const id = cid ?? 'none';
      const name = cid ? byId.get(cid)?.name ?? cid : 'ไม่ทราบแอด (ไม่ได้ติ๊กเข้า Meta / organic)';
      rows.push(explainActual({ date, campaign_id: id, name, stage_id: cid ? campaignSettings.get(cid)?.stage_id ?? null : null }, { spend: 0, purchases: a.orders, purchase_value: a.revenue, clicks: 0 }, a));
    }
  }
  for (const [date, pages] of others) for (const [page, by] of pages) {
    const spend = page === 'second' ? second?.rows?.find((r) => r.date === date)?.spend ?? 0 : 0;
    const a = by.get(null) ?? (spend ? { orders: 0, revenue: 0, goods: 0, shipping: 0, cost: 0, fees: 0, units: 0, customer: 0, exact: 0, approx: 0, cost_known: 1 } : null);
    if (a) rows.push(explainActual({ date, campaign_id: `page-${page}`, name: page === 'second' ? 'เพจสอง (บิลและค่าแอดทั้งเพจ)' : 'บิลไม่ทราบเพจ', stage_id: null }, { spend, purchases: a.orders, purchase_value: a.revenue, clicks: 0 }, a));
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.revenue - a.revenue);
  return { window, rows, uploaded: uploadedDates, second_error: split?.on && !second?.rows ? second?.error ?? 'อ่านไม่ได้' : null, fetched_at: data.fetchedAt(), warning: data.warning() };
}

/**
 * One day's revenue events per campaign, each order matched to the campaign's promos (from the cost sheet, or
 * the product line's cost with the promos in the campaign name) and costed, with that day's ad spend.
 */
async function conversions(env: Env, date: string, window: Window) {
  const [{ data }, sections, campaignSettings, costs, settings, cc] = await Promise.all([
    metaData(env), loadSections(env.DB), loadCampaignSettings(env.DB), loadCosts(env.DB), loadSettings(env.DB), loadCampaignCosts(env.DB),
  ]);
  const err = (e: unknown) => { throw new BadRequest(e instanceof MetaCacheError ? e.message : friendlyMetaError(e)); };
  const [hours, days, entities] = await Promise.all([data.hourly(date).catch(err), data.dailyAll(window).catch(() => []), withMetrics(data, [['campaign', ECONOMICS_WINDOW]])]);
  const cod = codOf(settings);
  const nameOf = new Map(entities.filter((e) => e.level === 'campaign').map((e) => [e.id, e.name]));
  const spendOf = new Map(days.filter((d) => d.date === date).map((d) => [d.campaign_id, d.spend]));
  const tiersOf = makeTierResolver({ entities, sections, campaignSettings, costs, cod, campaignCosts: cc.costs });
  // Keep the store fresh with what was just fetched (except today, still being tagged).
  if (date < bkkDate(0)) await saveConversionDay(env.DB, date, hours).catch(() => {});

  const byCampaign = new Map<string, typeof hours>();
  for (const h of hours) byCampaign.set(h.campaign_id, [...(byCampaign.get(h.campaign_id) ?? []), h]);
  const campaigns = [...byCampaign].map(([id, hs]) => {
    const name = nameOf.get(id) ?? id;
    const t = tiersOf(id, name);
    const day = campaignDay(hs.sort((a, b) => a.hour.localeCompare(b.hour)), t.tiers, cod.fee);
    const spend = spendOf.get(id) ?? null;
    const costed = t.tiers.length > 0;
    return {
      campaign_id: id, name, stage_id: campaignSettings.get(id)?.stage_id ?? null,
      tiers: t.tiers, cost_source: t.source, cost_label: t.label,
      count: day.count, value: day.value, matched: day.matched, match_rate: day.match_rate,
      cost: costed ? day.cost : null,
      spend,
      // COD surcharges are in the value (income) and not in the cost.
      profit: costed && spend !== null ? day.value - day.cost - spend : null,
      orders: day.orders,
    };
  }).sort((a, b) => b.value - a.value);
  return { date, cod_fee: cod.fee, campaigns, fetched_at: data.fetchedAt() };
}

async function ideas(env: Env) {
  const [{ data }, sections, campaignSettings, costs] = await Promise.all([
    metaData(env), loadSections(env.DB), loadCampaignSettings(env.DB), loadCosts(env.DB),
  ]);
  const entities = await withMetrics(data, [['campaign', 'last_7d'], ['campaign', 'last_30d']]);
  const be = breakevens(entities, sections, campaignSettings, costs, codOf(await loadSettings(env.DB)), (await loadCampaignCosts(env.DB)).costs);
  const changes = await recentBudgetChanges(env.DB, 3);
  const list = buildIdeas(entities.filter((e) => e.level === 'campaign').map((c) => ({
    campaign: c,
    recent_budget_change: changes.get(c.id) ?? null,
    m7: c.metrics.last_7d,
    m30: c.metrics.last_30d,
    stage_id: campaignSettings.get(c.id)?.stage_id ?? null,
    breakeven: be.get(c.id) ?? null,
  })));
  return { ideas: list, costs_loaded: costs.length > 0, meta_fetched_at: data.fetchedAt(), meta_warning: data.warning() };
}

/** What the next scheduled run would do, computed from cached data. Changes nothing on Meta or in D1. */
async function preview(env: Env, breakevenSource?: BreakevenSource) {
  const [{ data }, settings, state] = await Promise.all([metaData(env), loadSettings(env.DB), loadState(env.DB)]);
  const entities: Entity[] = data.entities.map((e) => ({ ...e, metrics: {} }));
  const now = new Date();
  const { plan, breakevens } = await planRun(env.DB, entities, (level, w) => data.insights(level, w), state, now, (w) => data.dailyAll(w), breakevenSource);
  const [cs, shop] = await Promise.all([loadCampaignSettings(env.DB), shopBreakeven(env.DB, settings, now)]);
  spaceIncreases(plan.decisions, entities, state, now, settings.guardrails.increase_gap_hours ?? INCREASE_GAP_HOURS, settings.guardrails.free_increase_below ?? FREE_INCREASE_BELOW);
  const winners = provenWinners(entities, cs, (id) => breakevens?.get(id)?.be ?? shop, settings.guardrails.winner_max_daily_budget ?? WINNER_MAX_BUDGET);
  capChanges(plan);
  const noop = { setStatus: async () => {}, setDailyBudget: async () => {} };
  await applyDecisions(plan.decisions, entities, noop, settings.guardrails, { last_action: { ...state.last_action } }, { dryRun: true, now, maxBudgetFor: (id) => winners.get(id) });
  const campaignOf = new Map(entities.map((e) => [e.id, e.campaign_id]));
  const pick = (d: { entity: { id: string; level: string; name: string }; plan: string; skipped_reason?: string; action: { type: string } }) => ({
    campaign_id: campaignOf.get(d.entity.id) ?? d.entity.id, entity_id: d.entity.id, level: d.entity.level, name: d.entity.name,
    action: d.action.type, plan: d.plan, skipped_reason: d.skipped_reason ?? null,
  });
  return {
    dry_run: settings.dry_run,
    kill_switch: settings.kill_switch,
    items: [...plan.decisions.map((d) => ({ ...pick(d), after: (d as any).after ?? null })), ...plan.moves.map((m) => ({ ...pick(m), action: 'move', move_to: m.move_to, after: null }))],
    notes: plan.notes,
    breakevens: breakevens ? [...breakevens].map(([campaign_id, b]) => ({ campaign_id, name: entities.find((e) => e.id === campaign_id)?.name ?? '', ...b })) : null,
  };
}

/** Stored hourly purchases for a window's dates (today live from Meta), and how many of its days are covered. */
async function txContext(env: Env, data: MetaData, window: Window) {
  const dates = windowDates(window);
  const { byCampaign, stored } = await loadConversionHours(env.DB, dates);
  let days = stored.size;
  const today = bkkDate(0);
  if (dates.includes(today)) {
    const live = await data.hourly(today).catch(() => null);
    if (live) {
      days += 1;
      // Today's live hours less the known-wrong purchases, like the stored days.
      const fixed = subtractAdjustments(live.map((r) => ({ ...r, date: today })), await loadAdjustments(env.DB, [today]), 'purchase_value');
      for (const r of fixed) byCampaign.set(r.campaign_id, [...(byCampaign.get(r.campaign_id) ?? []), { date: today, hour: r.hour, purchases: r.purchases, purchase_value: r.purchase_value }]);
    }
  }
  return { hours: byCampaign, days, windowDays: dates.length };
}

const finiteOrNull = (v: number | null | undefined) => (v !== null && v !== undefined && Number.isFinite(v) ? v : null);

/** JSON has no Infinity; the UI shows null as "–". */
function finite<T extends object | undefined>(m: T): T {
  if (!m) return m;
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' && !Number.isFinite(v) ? null : v])) as T;
}

/** 07:30 Discord note: yesterday's real numbers (Page365) when the file is in; the reminder waits until 10:00. */
/** Gives the Discord bot น้องอูนิ's picture (its profile) and name (nickname in the server of DISCORD_CHANNEL_ID). */
async function setBotPersona(env: Env): Promise<{ avatar: boolean; nick: boolean; error?: string }> {
  const api = (path: string, init?: RequestInit) => fetch(`https://discord.com/api/v10${path}`, { ...init, headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' } });
  const img = new Uint8Array(await (await env.ASSETS!.fetch(new Request('https://assets.local/uni.jpg'))).arrayBuffer());
  let bin = '';
  for (const b of img) bin += String.fromCharCode(b);
  const errors: string[] = [];
  const a = await api('/users/@me', { method: 'PATCH', body: JSON.stringify({ avatar: `data:image/jpeg;base64,${btoa(bin)}` }) });
  if (!a.ok) errors.push(`รูป ${a.status} ${(await a.text()).slice(0, 200)}`);
  const ch: any = await api(`/channels/${env.DISCORD_CHANNEL_ID}`).then((r) => r.json()).catch(() => ({}));
  let nick = false;
  if (ch.guild_id) {
    const n = await api(`/guilds/${ch.guild_id}/members/@me`, { method: 'PATCH', body: JSON.stringify({ nick: DISCORD_PERSONA.username }) });
    nick = n.ok;
    if (!n.ok) errors.push(`ชื่อ ${n.status} ${(await n.text()).slice(0, 200)}`);
  } else errors.push('หาเซิร์ฟเวอร์ของห้องไม่เจอ');
  return { avatar: a.ok, nick, ...(errors.length ? { error: errors.join(' · ') } : {}) };
}

/** อูนิ's chat report to #meta-chat: yesterday (07:30) or today so far (button). */
async function sendChatReport(env: Env, scope: 'yesterday' | 'today'): Promise<{ sent: boolean; threads: number }> {
  if (!env.DISCORD_CHAT_WEBHOOK_URL) throw new BadRequest('ยังไม่ได้ตั้ง DISCORD_CHAT_WEBHOOK_URL');
  const day = scope === 'yesterday' ? bkkDate(1) : bkkDate(0);
  const from = new Date(`${day}T00:00:00+07:00`).toISOString();
  const to = scope === 'yesterday' ? new Date(`${bkkDate(0)}T00:00:00+07:00`).toISOString() : new Date().toISOString();
  const d = await chatDay(env.DB, from, to);
  const names = new Map<string, string>();
  try { for (const e of (await metaData(env)).data.entities) if (e.level === 'campaign') names.set(e.id, e.name); } catch { /* names are a nicety */ }
  const thai = new Date(`${day}T00:00:00+07:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  const title = scope === 'yesterday' ? `แชท ${thai}` : `แชทวันนี้ ${thai} ถึง ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })}`;
  const sent = await pushDiscord(chatDayText(d, title, (id) => (id ? names.get(id) ?? `แคมเปญ ${id}` : 'ไม่ระบุแอด')), env.DISCORD_CHAT_WEBHOOK_URL).catch(() => false);
  return { sent: !!sent, threads: d.threads };
}

/** Conversations in a window, customers who wrote first and longest first, each line labelled by who wrote it. */
async function loadConversations(env: Env, from: string, to: string): Promise<Conversation[]> {
  const [msgs, refs, notes] = await Promise.all([
    env.DB.prepare('SELECT psid, at, from_page, text, attachments, sender_app FROM chat_messages WHERE at >= ? AND at < ? ORDER BY at').bind(from, to).all<{ psid: string; at: string; from_page: number; text: string | null; attachments: string | null; sender_app: string | null }>(),
    env.DB.prepare('SELECT psid, campaign_id FROM ad_referrals WHERE at >= ? AND at < ? GROUP BY psid').bind(new Date(Date.parse(from) - 7 * 86_400_000).toISOString(), to).all<{ psid: string; campaign_id: string | null }>(),
    env.DB.prepare('SELECT DISTINCT psid FROM order_notes WHERE at >= ? AND at < ?').bind(from, to).all<{ psid: string }>().catch(() => ({ results: [] as { psid: string }[] })),
  ]);
  const names = new Map<string, string>();
  try { for (const e of (await metaData(env)).data.entities) if (e.level === 'campaign') names.set(e.id, e.name); } catch { /* names are a nicety */ }
  const campOf = new Map(refs.results.map((r) => [r.psid, r.campaign_id]));
  const ordered = new Set(notes.results.map((n) => n.psid));
  const convs = new Map<string, Conversation>();
  for (const m of msgs.results) {
    const c = convs.get(m.psid) ?? { psid: m.psid, campaign: (() => { const id = campOf.get(m.psid); return id ? names.get(id) ?? 'แอดอื่น' : null; })(), ordered: ordered.has(m.psid), messages: [] };
    c.messages.push({ ...m, who: speaker(m.from_page, m.sender_app, env) }); convs.set(m.psid, c);
  }
  return [...convs.values()].filter((c) => c.messages.some((m) => !m.from_page)).sort((a, b) => b.messages.length - a.messages.length);
}

/**
 * One round of the answer bank: 'fix' reads the chats since the last round (Mon/Thu) and posts each proposed fix to
 * Discord with buttons; 'faq' builds the first bank from every stored chat and asks for a review on /botkb.
 */
async function kbRound(env: Env, mode: 'fix' | 'faq'): Promise<{ proposed: number; repeats?: number; customers: number; input_tokens: number; output_tokens: number }> {
  if (!aiEnabled(env)) throw new BadRequest('ยังไม่ได้ตั้ง ANTHROPIC_API_KEY');
  const last = await env.DB.prepare(`SELECT max(at) at FROM audit WHERE action = 'botkb.round'`).first<{ at: string | null }>();
  const from = mode === 'faq' || !last?.at ? new Date(Date.now() - 30 * 86_400_000).toISOString() : last.at;
  const list = await loadConversations(env, from, new Date().toISOString());
  if (!list.length) return { proposed: 0, customers: 0, input_tokens: 0, output_tokens: 0 };
  const t = transcript(list);
  // Answers already in the bot before these chats: the AI reports the ones the bot still gets wrong.
  const fixed = mode === 'fix' ? await fixedBefore(env.DB, from) : [];
  const r = await proposeItems(env, mode, t.text, list.length, fixed);
  await audit(env.DB, 'ai', 'botkb.round', mode, { proposed: r.items.length, repeats: r.repeats.map((x) => x.ref), checked: fixed.length, customers: list.length, read: t.used, input_tokens: r.input_tokens, output_tokens: r.output_tokens });
  for (const x of r.repeats) await audit(env.DB, 'ai', 'botkb.repeat', String(x.ref), x);
  if (approvalsEnabled(env)) {
    const mention = idList(env.DISCORD_DECIDER_IDS).map((id) => `<@${id}>`).join(' ');
    if (mode === 'faq') {
      await postBot(env, { content: `📚 อูนิทำ **คลังคำตอบบอทชุดแรก ${r.items.length} ข้อ** จากแชทจริงแล้วค่ะ ${mention ? `คุณ ${mention} ` : ''}รบกวนตรวจและกดอนุมัติที่หน้า https://pkjeans-ads.ads-web.workers.dev/botkb นะคะ 🙏` }, true);
    } else if (r.items.length) {
      await postBot(env, { content: `🛠 อูนิตรวจคำตอบบอท Meta AI (${list.length} แชทตั้งแต่รอบก่อน) เจอ **${r.items.length} เรื่องที่ควรแก้** ค่ะ ${mention ? `คุณ ${mention} ` : ''}กดทีละข้อได้เลยนะคะ 🙏` }, true);
      for (const it of r.items) {
        const id = await postBot(env, kbMessage(it, ''));
        if (id) await env.DB.prepare('UPDATE bot_kb SET message_id = ? WHERE id = ?').bind(id, it.id).run();
      }
    }
    if (r.repeats.length) await postBot(env, { content: repeatsText(r.repeats, fixed) });
  }
  // Autopilot: every new answer goes in without a press (and into the live Google Doc the bot reads).
  if (r.items.length && (await autopilot.loadAutopilot(env.DB)).botkb) {
    for (const it of r.items) await setKbStatus(env.DB, it.id, 'approved', autopilot.AUTO_WHO);
    const live = await docLive(env);
    if (live) await syncKbDoc(env, 'autopilot').catch(async (err) => { await postBot(env, { content: `⚠️ ออโต้เขียนคลังคำตอบลง Google Doc ไม่สำเร็จ: ${(err as Error).message}`.slice(0, 1900) }).catch(() => null); });
    if (approvalsEnabled(env)) await postBot(env, { content: `🤖 **อนุมัติเอง (ออโต้)** คำตอบใหม่ ${r.items.length} ข้อเข้าคลัง${live ? 'และใส่บอทแล้ว (Google Doc)' : 'แล้ว'} · เอาออกได้ที่ https://pkjeans-ads.ads-web.workers.dev/botkb` }).catch(() => null);
  }
  return { proposed: r.items.length, repeats: r.repeats.length, customers: list.length, input_tokens: r.input_tokens, output_tokens: r.output_tokens };
}

/** Monday 10:00 (and Tuesday again if still waiting): approved answers to paste into Business AI → tag the updater. */
async function kbReminder(env: Env, test = false): Promise<string | void> {
  const day = test ? 1 : new Date(Date.now() + 7 * 3_600_000).getUTCDay();
  if (day !== 1 && day !== 2) return;
  const n = (await env.DB.prepare(`SELECT count(*) n FROM bot_kb WHERE status = 'approved'`).first<{ n: number }>())?.n ?? 0;
  if ((!n && !test) || !approvalsEnabled(env)) return;
  if (await docLive(env)) return; // approvals go into the Google Doc by themselves; nobody pastes
  const ids = idList(env.DISCORD_KB_UPDATER_IDS).length ? idList(env.DISCORD_KB_UPDATER_IDS) : idList(env.DISCORD_DECIDER_IDS);
  const mention = ids.map((id) => `<@${id}>`).join(' ');
  return fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHAT_CHANNEL_ID || env.DISCORD_CHANNEL_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: `${test ? '🧪 **ข้อความทดสอบ** (หน้าตาการเตือนทุกวันจันทร์ 10:00)\n' : ''}📌 ${day === 2 ? 'อูนิเตือนอีกรอบค่ะ' : 'ถึงรอบอัปเดตบอทแล้วค่ะ'} คุณ ${mention || 'ทีม'} 🙏 มี **คำตอบที่แม็กซ์อนุมัติแล้ว ${n} ข้อ** รอใส่ในบอท Business AI\n1) เปิด https://pkjeans-ads.ads-web.workers.dev/botkb แล้วกด "คัดลอกทั้งหมด"\n2) Meta Business Suite → Business AI → วางในส่วนคำถาม-คำตอบ / คำแนะนำ\n3) กดปุ่ม **ใส่บอทแล้ว** ด้านล่าง น้องจะจดวันที่ไว้วัดผลค่ะ`,
      components: [{ type: 1, components: [{ type: 2, style: 3, label: '✅ ใส่บอทแล้ว', custom_id: 'kbapplied:all' }] }],
      allowed_mentions: { users: ids },
    }),
  }).then(async (res) => { if (res.ok) return 'ok'; const t = await res.text(); console.error('kb reminder', res.status, t); return `${res.status} ${t.slice(0, 200)}`; });
}

/**
 * The "✏️ แก้/อธิบายเพิ่ม" form. Edited text alone = approved as typed (into the Doc when live). With an explanation,
 * อูนิ rewrites the answer (an AI call, longer than Discord's 3 s, so the message is updated afterwards) and the
 * question is asked again with the new wording — one more ✅ puts it in the bot.
 */
async function kbFormSubmit(i: any, env: Env, ctx: ExecutionContext): Promise<Response> {
  const who = i.member?.user?.global_name || i.member?.user?.username || i.user?.username || 'ไม่ทราบชื่อ';
  const userId = String(i.member?.user?.id ?? i.user?.id ?? '');
  // Same people as the ✅/✏️/❌ buttons: approvers + the bot updaters (Fear).
  const allowed = [...idList(env.DISCORD_APPROVER_IDS), ...idList(env.DISCORD_KB_UPDATER_IDS)];
  if (allowed.length && !allowed.includes(userId)) return json({ type: 4, data: { content: 'ปุ่มนี้ให้กดได้เฉพาะคุณเบ้น คุณแม็กซ์ และคนอัปเดตบอทนะคะ 🙏', flags: 64 } });
  const id = Number(String(i.data.custom_id).slice(7));
  const it = await env.DB.prepare('SELECT * FROM bot_kb WHERE id = ?').bind(id).first<KbItem>();
  if (!it || it.status === 'applied' || it.status === 'rejected') return json({ type: 4, data: { content: 'ข้อนี้ตัดสินไปแล้วค่ะ', flags: 64 } });
  const v = modalValues(i.data);
  const draft = { answer: v.answer || it.answer, rule: v.rule || null };
  const extra = (v.extra ?? '').trim();
  if (!extra) {
    const saved = await editKb(env.DB, id, { question: it.question, ...draft }, `discord:${who}`);
    await audit(env.DB, `discord:${who}`, 'botkb.edit', String(id), { before: { answer: it.answer, rule: it.rule }, after: draft, via: 'discord' });
    const ok = await setKbStatus(env.DB, id, 'approved', `discord:${who}`);
    const live = await docLive(env);
    if (live) ctx.waitUntil(syncKbDoc(env, `discord:${who}`).catch(async (err) => {
      await postBot(env, { content: `⚠️ อูนิเขียนคำตอบ #${id} ลง Google Doc ไม่สำเร็จค่ะ: ${(err as Error).message}`.slice(0, 1900) });
    }));
    const m = kbMessage(ok ?? saved ?? it, '');
    return json({ type: 7, data: { content: `${m.content}\n✏️ **${who} แก้คำตอบแล้ว** ${live ? '✅ เข้าคลังและใส่บอทให้แล้วค่ะ (Google Doc)' : '✅ เข้าคลังคำตอบแล้วค่ะ'}`.slice(0, 2000), components: [] } });
  }
  // With an explanation (Benz 23 Oct: a press in Discord goes into the Doc, no second press): answer now (deferred),
  // rewrite, approve, write the Doc, then show the wording that went in with a button to take it back out.
  const token = String(i.token ?? '');
  ctx.waitUntil((async () => {
    const next = await rewriteKb(env, it, draft, extra);
    const saved = await editKb(env.DB, id, { question: it.question, ...next }, `discord:${who}`);
    await audit(env.DB, `discord:${who}`, 'botkb.explain', String(id), { extra, before: { answer: it.answer, rule: it.rule }, after: next });
    const ok = await setKbStatus(env.DB, id, 'approved', `discord:${who}`);
    const live = await docLive(env);
    if (live) await syncKbDoc(env, `discord:${who}`);
    const m = kbMessage(ok ?? saved ?? it, '');
    await fetch(`https://discord.com/api/v10/webhooks/${env.DISCORD_APP_ID}/${token}/messages/@original`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: `${m.content}\n📝 **${who} อธิบายเพิ่ม:** ${extra}\n✅ อูนิเขียนคำตอบใหม่ตามนี้ ${live ? 'และใส่บอทให้แล้วค่ะ (Google Doc)' : 'และเข้าคลังแล้วค่ะ'}`.slice(0, 2000),
        components: [{ type: 1, components: [{ type: 2, style: 4, label: '↩️ เอาออกจากบอท', custom_id: `kbout:${id}` }] }],
      }),
    });
  })().catch(async (err) => {
    console.error('kb rewrite', err);
    await postBot(env, { content: `⚠️ อูนิเขียนคำตอบ #${id} ใหม่ไม่สำเร็จค่ะ: ${(err as Error).message} — แก้เองได้ที่ /botkb`.slice(0, 1900) });
  }));
  return json({ type: 6 });
}

const thDate = () => new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });

async function kbInBank(db: D1Database): Promise<KbItem[]> {
  return (await db.prepare(`SELECT * FROM bot_kb WHERE status IN ('approved','applied') ORDER BY id`).all<KbItem>()).results;
}

/** Rewrites the Google Doc from the bank and marks what it wrote as applied. Only when live (botKbDoc.ts). */
async function syncKbDoc(env: Env, who: string): Promise<{ written: boolean; items: number; applied: number }> {
  if (!(await docLive(env))) return { written: false, items: 0, applied: 0 };
  const items = await kbInBank(env.DB);
  await writeDoc(env, docText(items, thDate()));
  const applied = await markApplied(env.DB, items.filter((i) => i.status === 'approved').map((i) => i.id));
  await audit(env.DB, who, 'botkb.doc_write', 'bot_kb', { items: items.length, applied });
  return { written: true, items: items.length, applied };
}

/** อูนิ's AI read of a day's chats → #meta-chat. One model call per day; tokens are logged in audit. */
async function sendChatInsights(env: Env, scope: 'yesterday' | 'today'): Promise<{ sent: boolean; customers: number; read: number; input_tokens: number; output_tokens: number }> {
  if (!aiEnabled(env)) throw new BadRequest('ยังไม่ได้ตั้ง ANTHROPIC_API_KEY');
  if (!env.DISCORD_CHAT_WEBHOOK_URL) throw new BadRequest('ยังไม่ได้ตั้ง DISCORD_CHAT_WEBHOOK_URL');
  const day = scope === 'yesterday' ? bkkDate(1) : bkkDate(0);
  const from = new Date(`${day}T00:00:00+07:00`).toISOString();
  const to = scope === 'yesterday' ? new Date(`${bkkDate(0)}T00:00:00+07:00`).toISOString() : new Date().toISOString();
  const list = await loadConversations(env, from, to);
  const thai = new Date(`${day}T00:00:00+07:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  if (!list.length) return { sent: false, customers: 0, read: 0, input_tokens: 0, output_tokens: 0 };
  const t = transcript(list);
  const ai = await askAI(env, INSIGHT_SYSTEM, insightPrompt(thai, t, list.length));
  // "บอทพลาด: N" is for counting, not for the team; stored with the read so the 7-day rate can be worked out.
  const be = botErrors(ai.text);
  const head = `🧠 **อูนิอ่านแชท ${scope === 'yesterday' ? thai : `วันนี้ ${thai} (ถึงตอนนี้)`}** · ${list.length} คน${t.used < list.length ? ` (อ่าน ${t.used})` : ''}\n`;
  await audit(env.DB, 'ai', 'chat.insights', day, { model: ai.model, input_tokens: ai.input_tokens, output_tokens: ai.output_tokens, customers: list.length, read: t.used, bot_errors: be.n, text: be.text.slice(0, 4000) }).catch(() => null);
  const rate = scope === 'yesterday' ? `\n${botRateText(await botErrorDays(env.DB, day), day)}` : '';
  const sent = await pushDiscord(head + be.text + citeKey(be.text, list.slice(0, t.used)) + rate, env.DISCORD_CHAT_WEBHOOK_URL).catch(() => false);
  return { sent: !!sent, customers: list.length, read: t.used, input_tokens: ai.input_tokens, output_tokens: ai.output_tokens };
}

/**
 * Bot mistakes per day for the last 14 days, from the AI reads (the latest read of each day). The count is over the
 * customers the AI actually read, so a day cut short by length doesn't look better than it was.
 */
async function botErrorDays(db: D1Database, today: string): Promise<{ day: string; errors: number; customers: number }[]> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
  const { results } = await db.prepare(`SELECT target day, json_extract(detail, '$.bot_errors') errors, json_extract(detail, '$.read') customers FROM audit a
    WHERE action = 'chat.insights' AND target > ?1 AND target <= ?2 AND json_extract(detail, '$.bot_errors') IS NOT NULL
      AND at = (SELECT max(at) FROM audit b WHERE b.action = 'chat.insights' AND b.target = a.target)`).bind(from, today).all<{ day: string; errors: number; customers: number }>();
  return results;
}

async function dailyDigest(env: Env): Promise<void> {
  await salesDigest(env, bkkDate(1));
  if (env.DISCORD_WEBHOOK_URL) {
    const g = await loadGoal(env, null, 'shop').catch(() => null);
    if (g) await pushDiscord(goalText(g), env.DISCORD_WEBHOOK_URL);
  }
  await opsReport(env, bkkDate(1)).catch((err) => console.error('ops report', err));
  await aiCostReport(env, bkkDate(1)).catch((err) => console.error('ai cost report', err));
}

/** Yesterday's AI bill by job (worker/aiCost.ts) → #report, right after the back-office report. */
async function aiCostReport(env: Env, date: string): Promise<boolean> {
  const hook = env.DISCORD_REPORT_WEBHOOK_URL || env.DISCORD_WEBHOOK_URL;
  if (!hook) return false;
  return !!(await pushDiscord(aiCostText(await aiCostFacts(env.DB, date)), hook));
}

/** Back office (order sheets, units sold, marketplace money, owed to suppliers, unknown SKUs) → #report. */
async function opsReport(env: Env, date: string): Promise<boolean> {
  const hook = env.DISCORD_REPORT_WEBHOOK_URL || env.DISCORD_WEBHOOK_URL;
  if (!hook) return false;
  return !!(await pushDiscord(opsText(await opsFacts(env.DB, date)), hook));
}

/** Meta spend per day for a range, with each campaign's part; Meta takes at most 31 days per call, so longer ranges are split. */
async function dailySpend(env: Env, from: string, to: string): Promise<DaySpend[]> {
  const { data } = await metaData(env);
  const names = new Map(data.entities.map((e) => [e.id, e.name]));
  const spend = new Map<string, { spend: number; by: CampaignSpend[] }>();
  for (let start = from; start <= to;) {
    const end = new Date(Math.min(Date.parse(to), Date.parse(start) + 30 * 86400_000)).toISOString().slice(0, 10);
    for (const r of await data.dailyAll(`range:${start}:${end}` as Window)) {
      const d = spend.get(r.date) ?? { spend: 0, by: [] };
      d.spend += r.spend;
      if (r.spend) d.by.push({ id: r.campaign_id, name: names.get(r.campaign_id) ?? r.campaign_id, spend: r.spend });
      spend.set(r.date, d);
    }
    start = new Date(Date.parse(end) + 86400_000).toISOString().slice(0, 10);
  }
  return [...spend].map(([date, d]) => ({ date, spend: Math.round(d.spend * 100) / 100, by: d.by })).sort((a, b) => a.date.localeCompare(b.date));
}

/** The page split and page two's spend per day (nothing to read while the pages aren't told apart). */
async function splitSpend(env: Env, from: string, to: string): Promise<[SplitState, SecondSpend | null]> {
  const split = await loadSplit(env.DB);
  return [split, split.on ? await secondPageSpend(env, from < split.since ? split.since : from, to) : null];
}

/**
 * Month-to-date real net vs the monthly goal, the MER the goal needs, and the last 7 days' real MER.
 * 'main' (main page only) is what the cap raise and the brain decide on. 'shop' is what people are shown: every bill
 * and both ad accounts, as on the profit page, except mer_7d, which stays the main page's because it says whether the
 * cap may grow.
 */
async function loadGoal(env: Env, wanted: string | null = null, scope: 'main' | 'shop' = 'main'): Promise<GoalStatus> {
  const last = goalLastDay(wanted, bkkDate(1));
  const { month, daysInMonth, dates } = monthDates(last);
  const last7 = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(last) - i * 86400_000).toISOString().slice(0, 10));
  const all = [...new Set([...dates, ...last7])].sort();
  const [settings, uploads, orders] = await Promise.all([loadSettings(env.DB), loadUploads(env.DB, all), loadOrders(env.DB, all)]);
  // Spend per day from one Meta call over the whole span (cached; at most 31 days).
  const rows = uploads.size ? await (await metaData(env)).data.dailyAll(`range:${all[0]}:${last}` as Window) : [];
  const spend = new Map<string, number>();
  for (const r of rows) spend.set(r.date, (spend.get(r.date) ?? 0) + r.spend);
  const build = (os: typeof orders, spendOf: (d: string) => number) => {
    const byDate = new Map<string, typeof orders>();
    for (const o of os) byDate.set(o.date, [...(byDate.get(o.date) ?? []), o]);
    const net = (d: string): DayNet => dayNet(d, byDate.get(d) ?? [], settings.order_fees, spendOf(d));
    return goalStatus(month, daysInMonth, dates, dates.filter((d) => uploads.has(d)).map(net), last7.filter((d) => uploads.has(d)).map(net), settings.goal);
  };
  const main = build(orders.filter(isMain), (d) => spend.get(d) ?? 0);
  if (scope === 'main') return main;
  const [split, second] = await splitSpend(env, all[0], last);
  if (!split.on) return main;
  const two = new Map((second?.rows ?? []).map((r) => [r.date, r.spend]));
  return { ...build(orders, (d) => (spend.get(d) ?? 0) + (two.get(d) ?? 0)), mer_7d: main.mer_7d, mer_7d_days: main.mer_7d_days, second_error: second?.rows ? null : second?.error ?? 'อ่านไม่ได้' };
}

function goalText(g: GoalStatus): string {
  const b = (x: number) => Math.round(x).toLocaleString('th-TH');
  const pct = g.goal.monthly_net ? Math.round((g.net / g.goal.monthly_net) * 100) : 0;
  const monthTh = new Date(`${g.month}-01T00:00:00+07:00`).toLocaleDateString('th-TH', { month: 'long', timeZone: 'Asia/Bangkok' });
  return [
    `🎯 **เป้ากำไร${monthTh} ${b(g.goal.monthly_net)}** · ได้แล้ว **${b(g.net)}** (${pct}%) จาก ${g.days.length} วันที่มีไฟล์${g.missing.length ? ` · ขาดไฟล์ ${g.missing.length} วัน` : ''}`,
    g.avg_net === null ? '' : `เฉลี่ยวันละ ${b(g.avg_net)} → คาดสิ้นเดือน **${b(g.projected ?? 0)}** · ต้องได้วันละ **${b(g.needed_per_day)}** ถึงจะทัน`,
    g.second_error ? `⚠️ ยังไม่หักค่าแอดเพจสอง (${g.second_error.slice(0, 120)})` : '',
    `MER จริง 7 วัน${g.second_error === undefined ? '' : ' (เพจหลัก)'} ${g.mer_7d === null ? '– (ไฟล์ไม่ครบ)' : `**${g.mer_7d.toFixed(2)}**`} (เป้า ≥ ${g.goal.scale_mer})${g.target_revenue_per_day ? ` · ต้องขายวันละ ~${b(g.target_revenue_per_day)} ที่ MER นี้` : ''}`,
  ].filter(Boolean).join('\n');
}

/** Product families from the last 14 days of real orders, with last-7-day spend and real revenue per campaign. */
async function buildPostIdeas(env: Env) {
  const days14 = Array.from({ length: 14 }, (_, i) => bkkDate(i + 1)), days7 = days14.slice(0, 7);
  const [settings, orders, { data }] = await Promise.all([loadSettings(env.DB), loadOrders(env.DB, days14).then((os) => os.filter(isMain)), metaData(env)]);
  const ins = await data.insights('campaign', 'last_7d');
  const campaigns = data.entities.filter((e) => e.level === 'campaign').map((e) => ({ id: e.id, name: e.name, spend: ins.get(e.id)?.spend ?? 0 })).filter((c) => c.spend > 0);
  const uploaded = new Set(orders.map((o) => o.date)).size;
  const revenue = orders.reduce((t, o) => t + o.total, 0);
  const gross = orders.reduce((t, o) => t + o.total - (o.cost ?? 0) - orderFees(o, settings.order_fees), 0);
  const breakeven = revenue > 0 && gross > 0 ? revenue / gross : 2.8;
  const week = spendForUploadedDays(campaigns, days7, new Set(orders.map((o) => o.date)));
  const stats = familyStats(orders, settings.order_fees, week.campaigns, week.week);
  return { days: uploaded, breakeven, ideas: postIdeas(stats, breakeven, uploaded), families: stats.slice(0, 20) };
}

async function sendPostIdeas(env: Env): Promise<{ sent: boolean; ideas: number }> {
  const r = await buildPostIdeas(env);
  if (!r.days) return { sent: false, ideas: 0 };
  const sent = await postToDeciders(env, (mention) => postIdeasText(r.ideas, mention, r.days));
  return { sent, ideas: r.ideas.length };
}

/**
 * Today so far against the goal's daily pace. Today has no Page365 file yet, so revenue is Meta's tagged value
 * scaled by how real revenue compared to it over the last 7 uploaded days; net uses the month's gross margin.
 */
async function eveningPace(env: Env): Promise<void> {
  if (!env.DISCORD_WEBHOOK_URL) return;
  const g = await loadGoal(env);
  if (g.gross_margin === null) return;
  const { data } = await metaData(env);
  const [today, rows] = await Promise.all([data.insights('campaign', 'today'), data.dailyAll(`range:${bkkDate(7)}:${bkkDate(1)}` as Window)]);
  const spend = [...today.values()].reduce((t, m) => t + m.spend, 0);
  const tagged = [...today.values()].reduce((t, m) => t + m.purchase_value, 0);
  const real7 = g.days.filter((d) => d.date >= bkkDate(7));
  const metaOn = new Set(real7.map((d) => d.date));
  const meta7 = rows.filter((r) => metaOn.has(r.date)).reduce((t, r) => t + r.purchase_value, 0);
  const ratio = meta7 > 0 ? real7.reduce((t, d) => t + d.revenue, 0) / meta7 : 1;
  const revenue = tagged * ratio, net = revenue * g.gross_margin - spend;
  const need = g.needed_per_day, needRevenue = (need + spend) / g.gross_margin;
  const b = (x: number) => Math.round(x).toLocaleString('th-TH');
  await pushDiscord([
    `🎯 **วันนี้ถึง 20:00 เทียบเป้า** (ประมาณจากยอดแท็ก Meta × ${ratio.toFixed(2)} ตามของจริง 7 วัน)`,
    `ยอดขาย ~${b(revenue)} · ค่าแอด ${b(spend)} · กำไรสุทธิ ~**${b(net)}** · เป้าวันนี้ **${b(need)}** → ${net >= need ? `✅ เกินเป้า ${b(net - need)}` : `⚠️ ยังขาด ${b(need - net)} — ต้องขายรวมทั้งวัน ~${b(needRevenue)} (ชวนลูกค้าเพิ่มเป็นโปร 3 ตัวช่วยได้มากที่สุดค่ะ)`}`,
  ].join('\n'), env.DISCORD_WEBHOOK_URL);
}

/**
 * Weekly: real 7-day MER ≥ the goal's MER → ask in Discord to raise the shop-wide daily cap by goal.scale_pct;
 * below it → a note only. Nothing changes until someone presses the button.
 */
async function scaleCheck(env: Env): Promise<{ asked: boolean; reason: string }> {
  const [g, settings] = await Promise.all([loadGoal(env), loadSettings(env.DB)]);
  const cap = settings.guardrails.max_total_daily_budget;
  const say = async (reason: string, asked = false) => {
    if (!asked && env.DISCORD_WEBHOOK_URL) await pushDiscord(`📈 **เช็กขยายเพดานงบประจำสัปดาห์** — ${reason}`, env.DISCORD_WEBHOOK_URL).catch(() => false);
    return { asked, reason };
  };
  if (g.mer_7d === null) return say(`ไฟล์ Page365 7 วันล่าสุดมีแค่ ${g.mer_7d_days} วัน (ต้อง ≥ 6) — ยังไม่ขยาย เพดานคง ${cap.toLocaleString('th-TH')}`);
  if (g.mer_7d < g.goal.scale_mer) return say(`MER จริง 7 วัน ${g.mer_7d.toFixed(2)} ต่ำกว่าเกณฑ์ ${g.goal.scale_mer} — ยังไม่ขยาย เพดานคง ${cap.toLocaleString('th-TH')} · ให้กฎคุมความคุ้มก่อน`);
  if (!approvalsEnabled(env)) return say(`MER จริง 7 วัน ${g.mer_7d.toFixed(2)} ผ่านเกณฑ์ แต่ยังไม่ได้ตั้งบอท Discord — ขยายเองในหน้าตั้งค่า`);
  const now = new Date().toISOString();
  await expireOld(env, now, { capOnly: true }).catch(() => null);
  if ((await recentlyAsked(env.DB, new Date(Date.now() - 3 * 86_400_000).toISOString())).has('cap-up:shop')) return { asked: false, reason: 'ถามไปแล้ว รอคำตอบ' };
  const net7 = g.days.filter((d) => d.date >= bkkDate(7)).reduce((t, d) => t + d.net, 0);
  // Autopilot: raised at once (the kill switch still stops it), with a note instead of a question.
  if ((await autopilot.loadAutopilot(env.DB)).cap && !settings.kill_switch) {
    const to = nextCap(cap, g.goal.scale_pct);
    const next = { ...settings, guardrails: { ...settings.guardrails, max_total_daily_budget: to } };
    await saveSettings(env.DB, next);
    await audit(env.DB, 'autopilot', 'settings.update', 'settings', { before: settings, after: next, why: `MER 7 วัน ${g.mer_7d.toFixed(2)} ≥ ${g.goal.scale_mer}` });
    if (env.DISCORD_WEBHOOK_URL) await pushDiscord(`📈🤖 **ขยายเพดานงบเอง (ออโต้)** ${cap.toLocaleString('th-TH')} → **${to.toLocaleString('th-TH')}** บาท/วัน · MER จริง 7 วัน ${g.mer_7d.toFixed(2)} ≥ ${g.goal.scale_mer} · กำไรสุทธิ 7 วัน ~${Math.round(net7).toLocaleString('th-TH')} · ปิดออโต้ได้ที่หน้าตั้งค่า`, env.DISCORD_WEBHOOK_URL).catch(() => false);
    return { asked: false, reason: `ออโต้ขยายเพดานแล้ว ${cap} → ${to}` };
  }
  const p = { id: crypto.randomUUID(), created_at: now, kind: 'cap', entity_id: 'shop', entity_name: 'เพดานงบรวมต่อวัน', rule_id: 'cap-up',
    plan: `MER 7 วัน ${g.mer_7d.toFixed(2)} ≥ ${g.goal.scale_mer}`, detail: JSON.stringify({ from: cap, to: nextCap(cap, g.goal.scale_pct), pct: g.goal.scale_pct, mer: g.mer_7d, need: g.goal.scale_mer, net7 }),
    status: 'pending', decided_by: null, decided_at: null, message_id: null } as Proposal;
  await saveProposals(env.DB, [p]);
  const id = await postProposal(env, p);
  if (id) await env.DB.prepare('UPDATE proposals SET message_id = ? WHERE id = ?').bind(id, p.id).run();
  return { asked: !!id, reason: `MER จริง 7 วัน ${g.mer_7d.toFixed(2)} ผ่านเกณฑ์ — ถามใน Discord แล้ว (${cap} → ${nextCap(cap, g.goal.scale_pct)})` };
}

const thaiDay = (date: string) => new Date(`${date}T00:00:00+07:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

/** 10:00: yesterday's file still missing → tag the uploaders with buttons (bot), else a plain webhook note. */
class IngestError extends Error {}

/** After a bill leaves a day or changes page: credits, the day's real totals (every page) and the upload count. */
async function refreshP365Day(env: Env, date: string) {
  const credits = await recreditDates(env.DB, [date]);
  const all = await loadOrders(env.DB, [date]);
  await env.DB.batch([
    env.DB.prepare('UPDATE actual_sales SET orders = ?, pieces = ?, revenue = ? WHERE date = ?').bind(all.length, all.reduce((n, o) => n + o.units, 0), all.reduce((n, o) => n + o.total, 0), date),
    env.DB.prepare('UPDATE p365_uploads SET orders = ? WHERE date = ?').bind(all.length, date),
  ]);
  return credits[date] ?? null;
}

/**
 * Orders into the books, the same way for a file a person uploaded and for the system's own Page365 fetch:
 * normalise (names hashed, exchange slips skipped) → save → credit to campaigns → the day's actual_sales →
 * Page365 costs → the Discord digest. A person's file replaces a day the system fetched, whole.
 */
async function ingestOrders(env: Env, ctx: ExecutionContext, list: UploadedOrder[], by: string) {
  const read = await normaliseOrders(list, env.META_WEBHOOK_VERIFY_TOKEN ?? '');
  const { errors, skipped } = read;
  if (!read.orders.length) throw new IngestError(errors[0] ?? 'อ่านออเดอร์ไม่ได้');
  // Bills that don't count: marked on the sales page, or the same bill typed twice (p365.ts duplicateBills).
  const excluded = await loadExcluded(env.DB);
  const dups = duplicateBills(read.orders).filter((d) => !excluded.some((x) => x.order_no === d.order.order_no));
  if (dups.length) {
    const at = new Date().toISOString();
    excluded.push(...dups.map((d) => ({ order_no: d.order.order_no, date: d.order.date, total: d.order.total, units: d.order.units, why: `บิลซ้ำกับ #${d.of}`, by: 'auto', at })));
    await saveExcluded(env.DB, excluded);
    await audit(env.DB, by, 'p365.duplicate', dups.map((d) => d.order.order_no).join(','), dups.map((d) => ({ order_no: d.order.order_no, of: d.of, total: d.order.total })));
  }
  // A price no real bill has (p365.ts oddPriceBills): kept out, listed on the sales page, named in the day's digest.
  const odd = oddPriceBills(read.orders).filter((o) => !excluded.some((x) => x.order_no === o.order_no));
  if (odd.length) {
    const at = new Date().toISOString();
    excluded.push(...odd.map((o) => ({ order_no: o.order_no, date: o.date, total: o.total, units: o.units, why: oddPriceWhy(o), by: 'auto', at })));
    await saveExcluded(env.DB, excluded);
    await audit(env.DB, by, 'p365.odd_price', odd.map((o) => o.order_no).join(','), odd.map((o) => ({ order_no: o.order_no, date: o.date, total: o.total, units: o.units })));
  }
  const drop = new Set(excluded.map((x) => x.order_no));
  const orders = read.orders.filter((o) => !drop.has(o.order_no));
  if (!orders.length) throw new IngestError('ทุกบิลในไฟล์อยู่ในรายการไม่นับ');
  const dates = [...new Set(orders.map((o) => o.date))].sort();
  if (by !== AUTO_BY) {
    await env.DB.prepare(`DELETE FROM p365_orders WHERE date IN (SELECT date FROM p365_uploads WHERE uploaded_by = ? AND date IN (SELECT value FROM json_each(?)))`)
      .bind(AUTO_BY, JSON.stringify(dates)).run();
  }
  await saveOrders(env.DB, orders, by);
  // Which page each bill came from, as Page365 showed it (only the system's own fetch knows; a person's choice stays).
  const dateOf = new Map(orders.map((o) => [o.order_no, o.date]));
  await savePages(env.DB, (list as (UploadedOrder & Partial<BillPage>)[]).filter((o) => o.page && dateOf.has(String(o.order_no)))
    .map((o) => ({ order_no: String(o.order_no), date: dateOf.get(String(o.order_no))!, page: o.page!, opener: o.opener ?? null })));
  const credits = await recreditDates(env.DB, dates);
  // The day's real totals, so the actual-vs-Meta comparison fills itself in.
  const now = new Date().toISOString();
  const note = by === AUTO_BY ? 'ดึงจาก Page365 เอง' : 'จากไฟล์ Page365';
  await env.DB.batch(dates.map((d) => {
    const os = orders.filter((o) => o.date === d);
    return env.DB.prepare(`INSERT INTO actual_sales (date, orders, pieces, revenue, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET orders = excluded.orders, pieces = excluded.pieces, revenue = excluded.revenue, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(d, os.length, os.reduce((n, o) => n + o.units, 0), os.reduce((n, o) => n + o.total, 0), note, by, now);
  }));
  await audit(env.DB, by, 'p365.upload', dates.join(','), { orders: orders.length, errors: errors.length, skipped, credits });
  // Our ทุน follows Page365 wherever it differs (p365Costs.ts, Benz 27 Oct).
  const costs = await syncP365Costs(env.DB, by, { apply: true }).catch((err) => { console.error('p365 costs', err); return null; });
  ctx.waitUntil(Promise.all(dates.map((d) => salesDigest(env, d).catch((err) => console.error('digest', err)))));
  return { dates, orders: orders.length, errors, skipped, credits, costs: costs && { changed: costs.changes.length, missing: costs.missing.map((m) => m.key) } };
}

/** One step of a Page365 fetch job; when the bills are all read, the dry job gets its comparison with the uploaded file. */
async function fetchStep(env: Env, ctx: ExecutionContext, job: FetchJob): Promise<FetchJob> {
  if (job.phase !== 'ready') await fetchJobStep(job, p365Deps(env, (path) => p365Call(env, path), (psids, max) => nameHashes(env, psids, max)));
  if (job.phase !== 'ready') return job;
  const { orders } = await normaliseOrders(job.orders, env.META_WEBHOOK_VERIFY_TOKEN ?? '');
  const day = orders.filter((o) => o.date === job.date);
  const by = await uploadedBy(env.DB, job.date);
  const file = manualFileFor(by) ? await loadOrders(env.DB, [job.date]) : null;
  job.compare = compareDay(job.date, day, file, job.excluded);
  if (job.dry) {
    job.result = { saved: false, why: 'ทดลอง — ไม่ได้บันทึก', orders: day.length };
  } else if (manualFileFor(by)) {
    job.result = { saved: false, why: `มีไฟล์ที่อัปโหลดแล้ว (${by}) — ใช้ไฟล์นั้น`, orders: day.length };
  } else if (!day.length) {
    job.result = { saved: false, why: 'ไม่พบออเดอร์ของวันนั้นใน Page365', orders: 0 };
  } else if (await tooFewOrders(env.DB, job.date, day.length)) {
    // Guard (1 Dec: 53 orders saved for ~205 order notes, and the morning rules cut on it): far fewer bills than the
    // admins' order notes means something was left out — nothing is saved, the watchdog says the day is missing, and
    // the rules use Meta's numbers for it rather than a wrong low count.
    const notes = await orderNotesOn(env.DB, job.date);
    job.result = { saved: false, why: `ออเดอร์น้อยผิดปกติ: ดึงได้ ${day.length} แต่แอดมินสรุปออเดอร์ในแชท ${notes} — ไม่บันทึก`, orders: day.length };
    await audit(env.DB, AUTO_BY, 'p365.fetch.refused', job.date, { fetched: day.length, notes, tries: job.tries ?? 1 }).catch(() => null);
  } else {
    await ingestOrders(env, ctx, job.orders, AUTO_BY);
    job.result = { saved: true, why: 'บันทึกแล้ว', orders: day.length };
  }
  job.phase = 'done';
  job.finished_at = new Date().toISOString();
  job.orders = []; // done: the books hold them; keep only the summary
  return job;
}

const lateOn = async (db: D1Database) => (await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(LATE_SWITCH).first<{ value: string }>())?.value === 'on';

/** One step of the late-bill job; when all is read it adds the bills (or, dry, only says which). */
async function lateRun(env: Env, job: LateJob, by: string): Promise<LateJob> {
  if (job.phase !== 'ready') await lateStep(env.DB, job, p365Deps(env, (path) => p365Call(env, path), (psids, max) => nameHashes(env, psids, max)));
  if (job.error) job.tries_failed++;
  if (job.phase !== 'ready') return job;
  const { add, left } = await lateBills(env.DB, job, env.META_WEBHOOK_VERIFY_TOKEN ?? '');
  const shown = new Map(job.orders.map((o) => [String(o.order_no), o]));
  job.days = lateDays(add, new Set(add.filter((o) => shown.get(o.order_no)?.page !== 'main').map((o) => o.order_no)));
  const total = add.reduce((t, o) => t + o.total, 0);
  if (!job.dry && add.length) {
    await saveOrders(env.DB, add, AUTO_BY);
    await savePages(env.DB, add.map((o) => ({ order_no: o.order_no, date: o.date, page: shown.get(o.order_no)?.page ?? 'unknown', opener: shown.get(o.order_no)?.opener ?? null })));
    for (const d of job.days) await refreshP365Day(env, d.date);
    await audit(env.DB, by, 'p365.late.add', `${job.from}..${job.to}`, { bills: add.map((o) => o.order_no), total, left: left.map((x) => ({ order_no: x.order.order_no, why: x.why })) });
    await syncP365Costs(env.DB, by, { apply: true }).catch((err) => console.error('p365 costs', err));
  }
  job.result = { saved: !job.dry && add.length > 0, why: `${job.dry ? 'ทดลอง — ไม่ได้บันทึก · ' : ''}${add.length ? `บิลที่เติมทีหลัง ${add.length} ใบ` : 'ไม่มีบิลตกหล่น'}${left.length ? ` · ไม่เพิ่ม ${left.map((x) => `#${x.order.order_no} (${x.why})`).join(', ')}` : ''}`, orders: add.length };
  job.phase = 'done'; job.finished_at = new Date().toISOString(); job.orders = [];
  return job;
}

/** Morning tick once the day's own work is over: one step of today's late-bill job. True when it used the tick. */
async function lateTick(env: Env): Promise<boolean> {
  if (!(await lateOn(env.DB)) || !(await fetchOn(env.DB))) return false;
  let job = (await loadJob(env.DB, LATE_LIVE)) as LateJob | null;
  const act = lateAction(job, bkkDate(0));
  if (act === 'skip') return false;
  if (act === 'new' || !job) { const from = bkkDate(LATE_DAYS), to = bkkDate(1); job = newLateJob(from, to, await autoDays(env.DB, from, to), false); }
  job = await lateRun(env, job, AUTO_BY);
  await saveJob(env.DB, LATE_LIVE, job);
  if (job.error) console.error('late bills', job.error);
  return true;
}

/** The admins' order notes typed that Bangkok day (one per order, roughly). */
async function orderNotesOn(db: D1Database, date: string): Promise<number> {
  const start = new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 3_600_000).toISOString();
  const end = new Date(Date.parse(start) + 86_400_000).toISOString();
  return (await db.prepare('SELECT count(*) n FROM order_notes WHERE at >= ? AND at < ?').bind(start, end).first<{ n: number }>().catch(() => null))?.n ?? 0;
}
/** Fewer than 80% of the day's order notes (with at least 20 notes to judge by). */
async function tooFewOrders(db: D1Database, date: string, fetched: number): Promise<boolean> {
  const notes = await orderNotesOn(db, date);
  return notes >= 20 && fetched < notes * 0.8;
}

/** What the dashboard sees of a job (no orders, no PSIDs). */
function jobView(job: FetchJob) {
  const { orders, pending, costs, excluded, ...rest } = job;
  return { ...rest, read: orders.length, pending: pending.length, excluded: excluded.length };
}

/**
 * Morning tick (every 10 min 08:00–13:50) with the switch on: yesterday not in the books yet → one fetch step.
 * Returns true when it used this tick (the rule run then waits for the next tick, inside the 50-request limit).
 */
async function morningFetch(env: Env, ctx: ExecutionContext): Promise<boolean> {
  if (!(await fetchOn(env.DB))) return false;
  const date = bkkDate(1);
  let job = await loadJob(env.DB, LIVE_KEY);
  const act = manualFileFor(await uploadedBy(env.DB, date)) ? 'skip' : fetchAction(job, date, new Date());
  // Nothing to fetch: bills in the books without a page yet (a day uploaded as a file) are read instead, a step per tick.
  if (act === 'skip') return (await loadSplit(env.DB)).on ? fillStep(env).then((r) => r.read + r.left > 0, (err) => { console.error('page fill', err); return false; }) : false;
  // 'retry': the last attempt wasn't saved or got stuck — the system reads the day again by itself (p365Fetch.fetchAction).
  if (act === 'new' || act === 'retry' || !job) job = { ...newJob(date, false), tries: act === 'retry' ? (job?.tries ?? 1) + 1 : 1 };
  job.error = null;
  job = await fetchStep(env, ctx, job);
  await saveJob(env.DB, LIVE_KEY, job);
  if (job.error) console.error('p365 fetch', job.error);
  return true;
}

/** One step of reading which page stored bills came from (pageSplit.ts fillPages); the days it touched are credited again. */
async function fillStep(env: Env) {
  const r = await fillPages(env.DB, (path) => p365Call(env, path), AUTO_BY);
  if ((await loadSplit(env.DB)).on) for (const d of r.dates) await refreshP365Day(env, d);
  return r;
}

/** One step of the PK hold at the bill (stockPush.ts): Page365 reads through p365fill `call`. */
export async function stockPushTick(env: Env, force = false) {
  if (!env.P365_COOKIE) return null;
  return pushStep(env.DB, { get: (path) => p365Call(env as any, path), places: () => loadPlaces(env.DB, isPiaBillSku) }, { force });
}

async function uploadReminder(env: Env): Promise<void> {
  const date = bkkDate(1);
  if ((await loadUploads(env.DB, [date])).has(date)) return;
  if (approvalsEnabled(env) && await postUploadReminder(env, date, thaiDay(date))) return;
  if (env.DISCORD_WEBHOOK_URL) await pushDiscord(`📂 **${thaiDay(date)}** ยังไม่มีไฟล์ Page365 — รบกวน export ของเมื่อวานแล้วอัปโหลดที่หน้ายอดขายรายวันด้วยค่ะ`, env.DISCORD_WEBHOOK_URL);
}

/** One day's real numbers (Page365) to Discord; also sent the moment a file is uploaded. */
async function salesDigest(env: Env, date: string, remindIfMissing = false): Promise<void> {
  if (!env.DISCORD_WEBHOOK_URL) return;
  const thai = new Date(`${date}T00:00:00+07:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  const [uploads, orders, settings, [split, second]] = await Promise.all([loadUploads(env.DB, [date]), loadOrders(env.DB, [date]), loadSettings(env.DB), splitSpend(env, date, date)]);
  if (!uploads.has(date)) {
    if (remindIfMissing) await pushDiscord(`📂 **${thai}** ยังไม่มีไฟล์ Page365 — เคน export ของเมื่อวานแล้วอัปโหลดที่หน้ายอดขายรายวันด้วยครับ`, env.DISCORD_WEBHOOK_URL);
    return;
  }
  // Spend for that day. Meta (development tier) sometimes refuses a call; the message used to drop the ad cost
  // silently then, so the net looked missing. Now: yesterday direct, else the cached 30-day series, else say so.
  let ads: number | null = null;
  let adsError = '';
  const spendOf = (rows: { date: string; spend: number }[]) => { const day = rows.filter((d) => d.date === date); return day.length ? day.reduce((t, d) => t + d.spend, 0) : null; };
  if (date === bkkDate(1)) ads = await metaFor(env).dailyCampaignInsights('yesterday').then(spendOf).catch((err) => { adsError = String(err?.message ?? err); return null; });
  if (ads === null) ads = await metaData(env).then((m) => m.data.dailyAll('last_30d')).then(spendOf).catch((err) => { adsError = String(err?.message ?? err); return null; });
  const b = (x: number) => Math.round(x).toLocaleString('th-TH');
  const t = shopTotals(orders, settings.order_fees, ads ?? 0, second, [date], split);
  const { revenue, cost, fees, gross } = t, spent = ads === null ? null : t.ads, mainOrders = orders.filter(isMain).length;
  const lines = [
    `📊 **ของจริง ${thai}** (Page365 ${orders.length} ออเดอร์)`,
    `ยอดขาย ${b(revenue)} · ทุนสินค้า ${b(cost)} (${revenue ? Math.round((cost / revenue) * 100) : 0}%) · ค่าใช้จ่ายต่อออเดอร์ ${b(fees)}`,
    `กำไรขั้นต้น **${b(gross)}**${spent === null ? '' : ` · ค่าแอด ${b(spent)} (${revenue ? Math.round((spent / revenue) * 100) : 0}% ของยอด) · กำไรสุทธิ **${b(gross - spent)}** · MER ${spent ? (revenue / spent).toFixed(2) : '–'}`}`,
    ...(ads === null ? [`⚠️ ยังไม่หักค่าแอด — ดึงค่าแอดของวันนี้จาก Meta ไม่ได้${adsError ? ` (${adsError.slice(0, 120)})` : ' (Meta ยังไม่มีตัวเลขวันนั้น)'} · ดูกำไรสุทธิที่หน้ายอดขายรายวันแทนค่ะ`] : []),
    ...(t.ads_second_error ? [`⚠️ ยังไม่หักค่าแอดเพจสอง (${t.ads_second_error.slice(0, 120)})`] : []),
    `ไม่ใช่แอด ${t.organic_orders} ออเดอร์ ${b(t.organic_revenue)} · จับคู่แอดได้ ${mainOrders - t.organic_orders}/${mainOrders}${split.on ? ' บิลเพจหลัก' : ''}`,
  ];
  // The totals above are the whole shop's; this is what each page brought in.
  if (t.pages?.some((p) => p.page !== 'main' && p.orders)) lines.push(`📄 ${pagesLine(t.pages)} · เลือกเพจได้ที่หน้ายอดขาย (/catalog/sales)`);
  const repeat = await loadRepeat(env.DB, date).catch((err) => { console.error('repeat buyers', err); return null; });
  if (repeat) lines.push(repeatLine(repeat));
  // Bills the system kept out of this day by itself (duplicates, impossible prices), so someone checks them in Page365.
  const auto = (await loadExcluded(env.DB)).filter((x) => x.date === date && x.by === 'auto');
  if (auto.length) lines.push(`⚠️ ไม่นับ ${auto.length} บิล: ${auto.map((x) => `#${x.order_no} (${x.why})`).join(' · ')} — ถ้าเป็นยอดจริง กดนับคืนได้ที่หน้ายอดขาย`);
  await pushDiscord(lines.join('\n'), env.DISCORD_WEBHOOK_URL);
}

/**
 * A preset window, or a custom range "range:YYYY-MM-DD:YYYY-MM-DD" (Bangkok dates, like Ads Manager's picker):
 * at most 31 days (longer ones made the free-plan Worker time out), not in the future. Anything else falls back to 7 days.
 */
function parseView(w: string | null): Window {
  if (w && DASHBOARD_WINDOWS.includes(w as Window)) return w as Window;
  const m = w ? /^range:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(w) : null;
  if (m) {
    const [since, until] = m[1] <= m[2] ? [m[1], m[2]] : [m[2], m[1]];
    const days = (Date.parse(until) - Date.parse(since)) / 86_400_000;
    if (Number.isFinite(days) && days <= 30 && until <= bkkDate(0)) return `range:${since}:${until}` as Window;
  }
  return 'last_7d';
}

/** After a copy: the campaign's other open "คัดลอกเลย" questions are closed and lose their buttons. */
async function closeOtherDups(env: Env, p: Proposal, at: string): Promise<void> {
  const rows = await env.DB.prepare(`SELECT id, message_id FROM proposals WHERE kind = 'dup' AND entity_id = ? AND id <> ? AND status IN ('pending', 'failed')`).bind(p.entity_id, p.id).all<{ id: string; message_id: string | null }>();
  for (const r of rows.results ?? []) {
    await env.DB.prepare(`UPDATE proposals SET status = 'expired', decided_at = ? WHERE id = ? AND status IN ('pending', 'failed')`).bind(at, r.id).run();
    if (r.message_id) await editMessage(env, r.message_id, `~~คัดลอก "${p.entity_name}"~~ — คัดลอกไปแล้วจากข้อความล่าสุดค่ะ ข้อความนี้ไม่ใช้แล้ว`, []).catch(() => null);
  }
}

/**
 * Copies a winning campaign: checks the shop-wide cap and the ad count first, copies everything paused, sets the
 * copy's budget, then switches it on and puts it in the "testing" stage. Reports back by editing the question.
 */
async function copyWinner(env: Env, p: Proposal, who: string): Promise<void> {
  // A failed copy keeps a "try again" button (approvers only), e.g. after Meta refused it or the cap was full.
  const retry = [{ type: 1, components: [{ type: 2, style: 1, label: '🔁 ลองคัดลอกใหม่', custom_id: `dupretry:${p.id}` }] }];
  const done = async (status: string, content: string) => {
    if (status === 'failed') await audit(env.DB, `discord:${who}`, 'campaign.copy.failed', p.entity_id, { name: p.entity_name, text: content.slice(0, 300) }).catch(() => null);
    await env.DB.prepare('UPDATE proposals SET status = ? WHERE id = ?').bind(status, p.id).run();
    if (p.message_id) await editMessage(env, p.message_id, content, status === 'failed' ? retry : []);
  };
  try {
    const meta = metaFor(env);
    const [settings, entities, objs] = await Promise.all([loadSettings(env.DB), meta.listEntities(), meta.copyObjects(p.entity_id)]);
    // The start budget is read now (Settings), not from the question, so a retry uses today's setting.
    const budget = Math.max(settings.guardrails.start_daily_budget ?? DUP_START_BUDGET, settings.guardrails.min_daily_budget);
    const total = sumBudget(entities), cap = settings.guardrails.max_total_daily_budget;
    if (total + budget > cap) return done('failed', `❌ คัดลอก "${p.entity_name}" ไม่ได้ค่ะ — งบรวมตอนนี้ ${total.toLocaleString('th-TH')} + ${budget} จะเกินเพดาน ${cap.toLocaleString('th-TH')} (ขยายเพดานก่อน หรือรอกฎลดตัวอื่น)`);
    const n = objs.adsets.length + objs.ads.length;
    // Each object is its own Meta call (twice: copy, then switch on); the free plan allows 50 per press.
    if (!objs.ads.length || n > MAX_COPY_OBJECTS) return done('failed', `❌ คัดลอก "${p.entity_name}" อัตโนมัติไม่ได้ค่ะ — ${objs.ads.length ? `มีชุดโฆษณา ${objs.adsets.length} + โฆษณา ${objs.ads.length} ที่เปิดอยู่ (เกิน ${MAX_COPY_OBJECTS})` : 'ไม่มีโฆษณาที่เปิดอยู่'} รบกวนคัดลอกใน Ads Manager แล้วตั้งงบ ${budget} นะคะ`);
    const copy = await meta.copyCampaign(p.entity_id, ' (คัดลอก)');
    await meta.setDailyBudget(copy.id, budget);
    await meta.setStatus(copy.id, 'ACTIVE');
    for (const id of copy.children) await meta.setStatus(id, 'ACTIVE');
    const at = new Date().toISOString();
    await applyMoves(env.DB, [{ campaign_id: copy.id, name: `${p.entity_name} (คัดลอก)`, from: null, to: 'testing' }], at);
    await audit(env.DB, `discord:${who}`, 'campaign.copy', p.entity_id, { copy: copy.id, budget, children: copy.children.length });
    await closeOtherDups(env, p, at).catch((err) => console.error('close other dup questions', err));
    await done('approved', `🧬 **คัดลอกแล้วค่ะ** "${p.entity_name}" → แคมเปญใหม่ "${p.entity_name} (คัดลอก)" (ชุดโฆษณา ${objs.adsets.length} · โฆษณา ${objs.ads.length}) งบเริ่ม **${budget}/วัน** เปิดแล้ว อยู่กลุ่มทดสอบ จะไต่ +20% ทุกรอบถ้ายังคุ้มทุน จนถึง ${DUP_RAMP_TO.toLocaleString('th-TH')} — ${who} อนุมัติ ขอบคุณค่ะ 🙏`);
  } catch (err: any) {
    await done('failed', `❌ คัดลอก "${p.entity_name}" ไม่สำเร็จค่ะ: ${err?.message ?? err} — ถ้ามีแคมเปญ "(คัดลอก)" ค้างอยู่ใน Ads Manager (หยุดอยู่) ลบก่อนแล้วกดลองใหม่ได้ค่ะ`);
  }
}

/** The reminder's buttons: "uploaded" is checked against the uploads table; "not yet" keeps the buttons. */
async function uploadButton(env: Env, verb: string, date: string, who: string): Promise<Response> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ type: 4, data: { content: 'ไม่รู้จักวันที่นี้ค่ะ', flags: 64 } });
  const thai = thaiDay(date);
  const up = await loadUploads(env.DB, [date]);
  await audit(env.DB, `discord:${who}`, `p365.${verb === 'p365later' ? 'later' : 'done'}`, date, { uploaded: up.has(date) }).catch(() => null);
  if (verb === 'p365later') {
    const ids = idList(env.DISCORD_UPLOADER_IDS);
    return json({ type: 7, data: uploadReminderMessage(date, thai, ids.map((id) => `<@${id}>`).join(' '), `⏳ ${who} รับทราบแล้ว จะอัปโหลดให้เร็วที่สุดค่ะ (${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })})`) });
  }
  if (!up.has(date)) return json({ type: 4, data: { content: `น้องยังไม่เจอไฟล์ของ **${thai}** ในระบบเลยค่ะ 🙏 อัปโหลดที่หน้ายอดขายรายวัน (กดยืนยันให้เสร็จ) แล้วค่อยกดใหม่นะคะ`, flags: 64 } });
  const n = (await loadOrders(env.DB, [date])).length;
  return json({ type: 7, data: { content: `✅ **ไฟล์ Page365 ของ ${thai} เข้าระบบแล้วค่ะ** (${n} ออเดอร์) — ${who} ยืนยัน ขอบคุณมากค่ะ 🙏 สรุปยอดของจริงอยู่ในข้อความถัดไปนะคะ`, components: [] } });
}

/**
 * A button pressed in Discord. Ping → pong (Discord checks the URL with it); a button → do what it says, reply
 * by editing the question so everyone sees who decided what. Signed with the app's Ed25519 key.
 */
async function discordInteraction(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const body = await req.text();
  if (!env.DISCORD_APP_PUBLIC_KEY || !(await verifyDiscord(req, body, env.DISCORD_APP_PUBLIC_KEY))) return new Response('bad signature', { status: 401 });
  const i = JSON.parse(body);
  if (i.type === 1) return json({ type: 1 });
  const fr = await requestInteraction(i, env, ctx);
  if (fr) return fr;
  // "✏️ แก้/อธิบายเพิ่ม" form sent back (botKb.ts kbModal).
  if (i.type === 5 && String(i.data?.custom_id ?? '').startsWith('kbform:')) return kbFormSubmit(i, env, ctx);
  if (i.type === 5 && String(i.data?.custom_id ?? '').startsWith('grokno:')) return grokNoSubmit(i, env, ctx);
  if (i.type === 5 && String(i.data?.custom_id ?? '').startsWith('grokrevno:')) return grokRevNoSubmit(i, env, ctx);
  if (i.type !== 3) return json({ type: 4, data: { content: 'ยังไม่รองรับคำสั่งนี้', flags: 64 } });
  // The bot works in one channel only: a press from anywhere else is refused (only the presser sees the reply).
  const svc = String(i.data?.custom_id ?? '').startsWith('svcdone:');
  if (env.DISCORD_CHANNEL_ID && !svc && i.channel_id !== env.DISCORD_CHANNEL_ID && i.channel_id !== env.DISCORD_CHAT_CHANNEL_ID && i.channel_id !== env.DISCORD_STUDIO_CHANNEL_ID) return json({ type: 4, data: { content: 'บอทนี้ใช้ได้เฉพาะห้องรายงานแอด', flags: 64 } });
  const who = i.member?.user?.global_name || i.member?.user?.username || i.user?.username || 'ไม่ทราบชื่อ';
  // Only the listed people may decide (empty list = anyone in the channel); the refusal shows the presser their ID.
  const userId = String(i.member?.user?.id ?? i.user?.id ?? '');
  const approvers = idList(env.DISCORD_APPROVER_IDS);
  const [verb0, arg0] = String(i.data?.custom_id ?? '').split(':');
  // Answer-bank decisions (✅ ใส่คลัง / ✏️ แก้ / ❌ ไม่ใช้): approvers + the bot updaters (Fear, Benz 2026-11-09).
  const kbDeciders = [...approvers, ...idList(env.DISCORD_KB_UPDATER_IDS)];
  if (verb0 === 'grokad') return grokAdPress(i, env, ctx, who, userId, approvers);
  // The look back at posts launched before each one needed a press (grokAds.askReview).
  if (verb0 === 'grokrev') {
    if (approvers.length && !approvers.includes(userId)) return json({ type: 4, data: { content: `ปุ่มนี้ให้กดได้เฉพาะคุณแม็กซ์กับคุณเบ้นนะคะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    const [, setId, choice] = String(i.data?.custom_id ?? '').split(':');
    if (choice === 'no') return json({ type: 9, data: rejectModal(setId, 'grokrevno') });
    await audit(env.DB, `discord:${who}`, 'grokad.review_ok', setId, {});
    return json({ type: 7, data: { content: `${String(i.message?.content ?? '')}\n✅ **ผ่าน ให้วิ่งต่อ** — ${who}`.slice(0, 2000), components: [] } });
  }
  if (verb0 === 'kbapplied') {
    const allowed = [...approvers, ...idList(env.DISCORD_KB_UPDATER_IDS)];
    if (allowed.length && !allowed.includes(userId)) return json({ type: 4, data: { content: `ปุ่มนี้สำหรับคนอัปเดตบอทค่ะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    const n = await markApplied(env.DB);
    await audit(env.DB, `discord:${who}`, 'botkb.applied', 'bot_kb', { n });
    return json({ type: 7, data: { content: `✅ **ใส่บอทแล้วค่ะ** ${n} ข้อ — ${who} อัปเดต ${new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })} ขอบคุณค่ะ 🙏 น้องจะเทียบให้ว่าหลังแก้บอทตอบผิดน้อยลงไหมนะคะ`, components: [] } });
  }
  if (verb0 === 'svcdone') {
    // service ลูกค้า: Fear (or Benz/Max) closes the case; it must be a case posted in this channel.
    const allowed = [...approvers, ...idList(env.DISCORD_SERVICE_IDS)];
    if (allowed.length && !allowed.includes(userId)) return json({ type: 4, data: { content: `ปุ่มนี้สำหรับคนตอบลูกค้าค่ะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    const row = await env.DB.prepare('SELECT channel_id FROM service_cases WHERE id = ?').bind(Number(arg0)).first<{ channel_id: string | null }>();
    if (!row || row.channel_id !== i.channel_id) return json({ type: 4, data: { content: 'ไม่พบเคสนี้ในห้องนี้ค่ะ', flags: 64 } });
    const done = await closeCase(env.DB, Number(arg0), `discord:${who}`);
    const when = new Date().toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
    const before = String(i.message?.content ?? '').split('\n').filter((l: string) => !l.includes('จัดการจบแล้ว')).join('\n');
    return json({ type: 7, data: { content: `${before}\n${done ? `✅ **จัดการจบแล้ว** — ${who} · ${when}` : '✅ เคสนี้ปิดไปแล้วค่ะ'}`.slice(0, 2000), components: [] } });
  }
  if (verb0 === 'kbout') {
    // Takes an answer back out (after อูนิ's rewrite went in): rejected, and the Doc is rewritten without it.
    if (approvers.length && !approvers.includes(userId)) return json({ type: 4, data: { content: `ขอโทษค่ะ ปุ่มนี้ให้กดได้เฉพาะคุณเบ้นกับคุณแม็กซ์นะคะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    const it = await setKbStatus(env.DB, Number(arg0), 'rejected', `discord:${who}`, true);
    if (!it) return json({ type: 4, data: { content: 'ไม่พบข้อนี้แล้วค่ะ', flags: 64 } });
    if (await docLive(env)) ctx.waitUntil(syncKbDoc(env, `discord:${who}`).catch(async (err) => {
      await postBot(env, { content: `⚠️ อูนิเอา #${it.id} ออกจาก Google Doc ไม่สำเร็จค่ะ: ${(err as Error).message}`.slice(0, 1900) });
    }));
    const before = String(i.message?.content ?? '').split('\n').filter((l: string) => !l.startsWith('✅ อูนิเขียน')).join('\n');
    return json({ type: 7, data: { content: `${before}\n↩️ **เอาออกจากบอทแล้ว** — ${who} (แก้ใหม่ได้ที่ https://pkjeans-ads.ads-web.workers.dev/botkb)`.slice(0, 2000), components: [] } });
  }
  if (verb0 === 'kbedit') {
    if (kbDeciders.length && !kbDeciders.includes(userId)) return json({ type: 4, data: { content: `ขอโทษค่ะ ปุ่มนี้ให้กดได้เฉพาะคุณเบ้น คุณแม็กซ์ และคนอัปเดตบอทนะคะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    const it = await env.DB.prepare('SELECT * FROM bot_kb WHERE id = ?').bind(Number(arg0)).first<KbItem>();
    if (!it || it.status === 'applied' || it.status === 'rejected') return json({ type: 4, data: { content: 'ข้อนี้ตัดสินไปแล้วค่ะ — แก้ต่อได้ที่ https://pkjeans-ads.ads-web.workers.dev/botkb', flags: 64 } });
    return json({ type: 9, data: kbModal(it) });
  }
  if (verb0 === 'kbok' || verb0 === 'kbno') {
    if (kbDeciders.length && !kbDeciders.includes(userId)) return json({ type: 4, data: { content: `ขอโทษค่ะ ปุ่มนี้ให้กดได้เฉพาะคุณเบ้น คุณแม็กซ์ และคนอัปเดตบอทนะคะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    const it = await setKbStatus(env.DB, Number(arg0), verb0 === 'kbok' ? 'approved' : 'rejected', `discord:${who}`);
    if (!it) return json({ type: 7, data: { content: 'ข้อนี้ใส่บอทไปแล้ว หรือไม่พบแล้วค่ะ', components: [] } });
    const m = kbMessage(it, '');
    // Live Doc: write it now (after the reply — Discord wants an answer within 3 s); a failure is posted, not swallowed.
    const live = verb0 === 'kbok' && await docLive(env);
    if (live) ctx.waitUntil(syncKbDoc(env, `discord:${who}`).catch(async (err) => {
      console.error('botkb doc', err);
      await postBot(env, { content: `⚠️ อูนิเขียนคำตอบ #${it.id} ลง Google Doc ไม่สำเร็จค่ะ: ${(err as Error).message}`.slice(0, 1900) });
    }));
    return json({ type: 7, data: { content: `${m.content}\n${verb0 === 'kbok' ? (live ? '✅ **เข้าคลังและใส่บอทให้แล้วค่ะ** (Google Doc)' : '✅ **เข้าคลังคำตอบแล้วค่ะ**') : '❌ **ไม่ใช้ข้อนี้**'} — ${who}`, components: [] } });
  }
  if (verb0 === 'p365done' || verb0 === 'p365later') {
    const allowed = [...approvers, ...idList(env.DISCORD_UPLOADER_IDS)];
    if (allowed.length && !allowed.includes(userId)) return json({ type: 4, data: { content: `ปุ่มนี้สำหรับคนอัปโหลดไฟล์ Page365 ค่ะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
    return uploadButton(env, verb0, arg0 ?? '', who);
  }
  if (approvers.length && !approvers.includes(userId)) return json({ type: 4, data: { content: `ขอโทษค่ะ ปุ่มนี้ให้กดได้เฉพาะคุณเบ้นกับคุณแม็กซ์นะคะ 🙏 (Discord ID ของคุณ: ${userId})`, flags: 64 } });
  const [verb, id] = String(i.data?.custom_id ?? '').split(':');
  const p = await env.DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(id ?? '').first<Proposal>();
  const reply = (content: string) => json({ type: 7, data: { content, components: [] } });
  if (!p) return reply('ไม่พบคำถามนี้แล้ว');
  if (verb === 'dupretry' && p.kind === 'dup' && p.status === 'failed') {
    if ((await loadSettings(env.DB)).kill_switch) return json({ type: 4, data: { content: '⛔ ตอนนี้เปิด kill switch อยู่ (หน้าตั้งค่า) — น้องยังไม่ทำให้นะคะ', flags: 64 } });
    const at = new Date().toISOString();
    const claim = await claimDup(env.DB, p.id, 'failed', who, at);
    if (claim !== 'ok') return reply(claim);
    ctx.waitUntil(copyWinner(env, p, who).catch(() => null));
    return reply(`⏳ **น้องกำลังลองคัดลอกใหม่** "${p.entity_name}" ค่ะ — ${who} กด · เสร็จแล้วข้อความนี้จะเปลี่ยนนะคะ`);
  }
  if (p.status !== 'pending') return reply(`ตัดสินไปแล้ว (${p.status}) โดย ${p.decided_by ?? '-'}`);
  // Kill switch on: nothing that touches Meta or the spend cap; the question stays open for when it's switched off.
  if (blockedByKillSwitch(verb, p.kind) && (await loadSettings(env.DB)).kill_switch) {
    return json({ type: 4, data: { content: '⛔ ตอนนี้เปิด kill switch อยู่ (หน้าตั้งค่า) — น้องยังไม่ทำให้นะคะ ปิด kill switch แล้วกดใหม่ได้ค่ะ', flags: 64 } });
  }
  const at = new Date().toISOString();
  const d = JSON.parse(p.detail || '{}');
  const mark = (status: string) => env.DB.prepare('UPDATE proposals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = \'pending\'').bind(status, who, at, p.id).run();
  try {
    if (verb === 'approve' && p.kind === 'dup') {
      // Copying takes longer than Discord's 3-second reply window: claim it, answer now, finish in the background
      // and edit the question with the result.
      const claim = await claimDup(env.DB, p.id, 'pending', who, at);
      if (claim !== 'ok') return reply(claim);
      ctx.waitUntil(copyWinner(env, p, who).catch(() => null));
      return reply(`⏳ **น้องกำลังคัดลอก** "${p.entity_name}" ค่ะ — ${who} อนุมัติ · เสร็จแล้วข้อความนี้จะเปลี่ยนนะคะ`);
    }
    if (verb === 'approve' && p.kind === 'cap') {
      const settings = await loadSettings(env.DB);
      if (settings.guardrails.max_total_daily_budget !== d.from) {
        await mark('expired');
        return reply(`เพดานงบเปลี่ยนไปแล้ว (ตอนนี้ ${settings.guardrails.max_total_daily_budget}) — คำถามนี้ไม่ใช้แล้วค่ะ`);
      }
      const next = { ...settings, guardrails: { ...settings.guardrails, max_total_daily_budget: d.to } };
      await saveSettings(env.DB, next);
      await mark('approved');
      await audit(env.DB, `discord:${who}`, 'settings.update', 'settings', { before: settings, after: next });
      return reply(`📈 **ขยายเพดานงบแล้วค่ะ** ${Number(d.from).toLocaleString('th-TH')} → **${Number(d.to).toLocaleString('th-TH')}** บาท/วัน — ${who} อนุมัติ ขอบคุณค่ะ 🙏 กฎจะค่อยๆ เพิ่มงบตัวที่ทำกำไรรอบละไม่เกิน 20% นะคะ`);
    }
    if ((p.kind as string) === 'test') {
      await mark(verb === 'approve' ? 'approved' : 'rejected');
      return reply(`✅ **อูนิได้รับแล้วค่ะ** — ${who} กด "${verb === 'approve' ? 'อนุมัติ' : verb === 'reject' ? 'ไม่' : 'ย้ายไปทดสอบ'}" · บอทพร้อมใช้งาน (ข้อความนี้เป็นการทดสอบ ไม่ได้แตะแอดจริง)`);
    }
    if (verb === 'approve' && p.kind === 'pause') {
      await metaFor(env).setStatus(p.entity_id, 'PAUSED');
      await patchCachedEntity(env.DB, p.entity_id, { status: 'PAUSED' }).catch(() => null);
      await mark('approved');
      await audit(env.DB, `discord:${who}`, 'entity.status', p.entity_id, { status: 'PAUSED', rule: p.rule_id, name: p.entity_name });
      return reply(`⏸ **หยุดแล้วค่ะ** "${p.entity_name}" — ${who} อนุมัติ ขอบคุณค่ะ 🙏\nเหตุผล: \`${p.rule_id}\` ${p.plan}`);
    }
    if (verb === 'approve' && p.kind === 'move') {
      await applyMoves(env.DB, [{ campaign_id: p.entity_id, name: p.entity_name, from: d.move_from ?? null, to: d.move_to }], at);
      await mark('approved');
      return reply(`↘ **ย้ายแล้วค่ะ** "${p.entity_name}" → ${d.move_to} — ${who} อนุมัติ ขอบคุณค่ะ 🙏`);
    }
    if (verb === 'totesting') {
      // A pause question carries no move_from, so read the campaign's real stage (else the history said "from: none").
      const nowStage = (await loadCampaignSettings(env.DB).then((all) => all.get(p.entity_id)?.stage_id).catch(() => null)) ?? d.move_from ?? null;
      await applyMoves(env.DB, [{ campaign_id: p.entity_id, name: p.entity_name, from: nowStage, to: 'testing' }], at);
      await mark('rejected');
      await audit(env.DB, `discord:${who}`, 'proposal.totesting', p.entity_id, { rule: p.rule_id });
      return reply(`🔵 **รับทราบค่ะ ไม่หยุด — ย้ายไปกลุ่มทดสอบแล้ว** "${p.entity_name}" — ${who} ตัดสิน · กฎกลุ่มทดสอบจะดูแลงบต่อนะคะ`);
    }
    if (verb === 'reject') {
      await mark('rejected');
      await audit(env.DB, `discord:${who}`, 'proposal.reject', p.entity_id, { rule: p.rule_id, kind: p.kind });
      if (p.kind === 'cap') return reply(`✋ **รับทราบค่ะ ยังไม่ขยายเพดานงบ** (คง ${Number(d.from).toLocaleString('th-TH')}) — ${who} ตัดสิน · สัปดาห์หน้าน้องจะเช็กใหม่นะคะ`);
      return reply(`✋ **รับทราบค่ะ ยังไม่${p.kind === 'pause' ? 'หยุด' : 'ย้าย'}** "${p.entity_name}" — ${who} ตัดสิน · น้องจะไม่ถามเรื่องนี้ซ้ำ 3 วันนะคะ`);
    }
  } catch (err: any) {
    await mark('failed');
    return reply(`❌ ทำไม่สำเร็จ: ${err?.message ?? err} — ลองทำเองใน Ads Manager`);
  }
  return reply('ไม่รู้จักปุ่มนี้');
}

/** After a user change: push the email list to Cloudflare Access when the token is set; a failure is reported, not fatal. */
async function syncIfConfigured(env: Env, actor: string): Promise<{ ok: boolean; error?: string } | null> {
  if (!env.CF_API_TOKEN) return null;
  try {
    const users = await loadUsers(env.DB);
    const r = await syncAccess(env, [...ownerEmails(env), ...users.map((u) => u.email)]);
    await audit(env.DB, actor, 'users.access-sync', 'cloudflare', r);
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

/** One read-only statement: SELECT/WITH only, no word that writes (outside quotes), no second statement; ≤ 500 rows. */
export function readOnlySql(q: string): string {
  const sql = q.trim().replace(/;\s*$/, '');
  if (!sql) throw new BadRequest('ไม่มีคำสั่ง');
  if (sql.includes(';')) throw new BadRequest('ได้คำสั่งเดียว');
  if (!/^(select|with)\b/i.test(sql)) throw new BadRequest('SELECT / WITH เท่านั้น');
  if (/\b(insert|update|delete|replace|drop|alter|create|attach|detach|pragma|vacuum|reindex)\b/i.test(sql.replace(/'(?:[^']|'')*'/g, "''"))) {
    throw new BadRequest('คำสั่งนี้เขียนข้อมูลได้ — ไม่อนุญาต');
  }
  return `SELECT * FROM (${sql}) LIMIT 500`;
}

async function readOnlyQuery(db: D1Database, q: string): Promise<{ rows: unknown[]; rows_read: number }> {
  const r = await db.prepare(readOnlySql(q)).all();
  // BLOBs come back as long number arrays: show their size instead.
  const rows = r.results.map((row: any) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Array.isArray(v) ? `<blob ${v.length} bytes>` : v instanceof ArrayBuffer ? `<blob ${v.byteLength} bytes>` : v])));
  return { rows, rows_read: (r.meta as any)?.rows_read ?? 0 };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
