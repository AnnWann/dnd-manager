import { ApiError, handleApiError, jsonResponse, readJsonObject } from "../../../server/api.js"
import { prisma } from "../../../server/prisma.js"
import { access } from "./_preparation-clock.js"
import { parseCampaignCalendar } from "../../../src/shared/campaign/preparationCalendar.js"
import { effectiveWorldRules, worldSlot } from "../../../src/shared/campaign/preparationWorld.js"
import { parseWorldRule, playerWorld, rollWorldRule, worldData, worldTable, writeWorld } from "../../../server/preparationWorld.js"

type Context = { params?: Promise<{ campaignId?: string }> }

async function currentMinute(campaignId: string) {
 const row = await prisma.campaignPreparationClock.findUnique({
   where: { campaignId }, include: { calendar: { select: { archived: true, data: true } } },
 })
 return row && !row.calendar.archived
   ? parseCampaignCalendar((row.calendar.data as {calendar?: unknown}|null)?.calendar)?.currentMinute ?? null
   : null
}

export async function GET(request: Request, context?: Context) {
 try {
   const { campaignId, master } = await access(request, context)
   const stored = await prisma.campaignPreparationWorld.findUnique({ where: { campaignId } })
   const state = worldData(stored?.state)
   return jsonResponse(master ? { state, revision: stored?.revision ?? 0, minute: await currentMinute(campaignId) } : { visible: playerWorld(state) })
 } catch (error) { return handleApiError(error) }
}

export async function PATCH(request: Request, context?: Context) {
 try {
   const { campaignId, master } = await access(request, context)
   if (!master) throw new ApiError(403, "MASTER_REQUIRED", "Somente o mestre pode alterar as condições.")
   const input = await readJsonObject(request)
   const minute = await currentMinute(campaignId)
   const result = await prisma.$transaction(async tx => {
     const stored = await tx.campaignPreparationWorld.findUnique({ where: { campaignId } })
     if (input.revision !== (stored?.revision ?? 0)) throw new ApiError(409, "WORLD_CONFLICT", "O estado mudou. Atualize e tente novamente.")
     const state = worldData(stored?.state)
     if (input.action === "rule") {
       if (typeof input.tableId !== "string") throw new ApiError(400, "INVALID_TABLE", "Selecione uma tabela.")
       const table = await worldTable(tx, campaignId, input.tableId)
       if (!table) throw new ApiError(400, "INVALID_TABLE", "Selecione uma tabela ativa e configurada.")
       const rule = parseWorldRule(input, state.rules.find(rule=>rule.id===input.id))
       if (rule.locationId !== null && !await tx.campaignPreparationEntry.findFirst({
         where: { id: rule.locationId, campaignId, kind: "location", archived: false }, select: { id: true },
       })) throw new ApiError(400, "INVALID_LOCATION", "Selecione um local ativo.")
       const others = state.rules.filter(value => value.id !== rule.id)
       if (others.length >= 40 || others.some(value => value.locationId === rule.locationId && worldSlot(value.label) === worldSlot(rule.label))) {
         throw new ApiError(400, "DUPLICATE_WORLD_RULE", "Use um nome único por local. O limite da campanha é de 40 regras.")
       }
       state.rules = [...others, rule]
     } else if (input.action === "remove") {
       state.rules = state.rules.filter(rule => rule.id !== input.id)
       state.values = state.values.filter(value => value.ruleId !== input.id)
     } else if (input.action === "move") {
       const locationId = input.locationId
       if (locationId !== null && (typeof locationId !== "string" || !await tx.campaignPreparationEntry.findFirst({
         where: { id: locationId, campaignId, kind: "location", archived: false }, select: { id: true },
       }))) throw new ApiError(400, "INVALID_LOCATION", "Selecione um local ativo.")
       if (locationId !== state.locationId) {
         state.locationId = locationId
         for (const rule of effectiveWorldRules(state.rules, locationId).filter(value => value.onEntry)) {
           await rollWorldRule(tx, campaignId, state, rule, minute)
         }
       }
     } else if (input.action === "roll" || input.action === "event") {
       const active = effectiveWorldRules(state.rules, state.locationId)
       const rules = input.action === "roll" ? active.filter(rule => rule.id === input.id)
         : active.filter(rule => rule.event && typeof input.event === "string" && worldSlot(rule.event) === worldSlot(input.event))
       if (!rules.length) throw new ApiError(400, "INVALID_WORLD_RULE", "Nenhuma regra ativa para esta ação.")
       for (const rule of rules) {
         await rollWorldRule(tx, campaignId, state, rule, minute,
           input.action === "roll" && typeof input.rowId === "string" ? input.rowId : undefined)
       }
     } else throw new ApiError(400, "INVALID_ACTION", "Ação inválida.")
     if (stored) await writeWorld(tx, campaignId, stored.revision, state)
     else await tx.campaignPreparationWorld.create({ data: { campaignId, state } })
     return { state, revision: (stored?.revision ?? 0) + 1, minute }
   })
   return jsonResponse(result)
 } catch (error) { return handleApiError(error) }
}
