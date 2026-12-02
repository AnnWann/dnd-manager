import { advanceWorldTime } from "../../../server/preparationWorld.js"
import { ApiError, handleApiError, jsonResponse, readJsonObject } from "../../../server/api.js"
import { prisma } from "../../../server/prisma.js"
import { requireSession } from "../../../server/session.js"
import { savePreparationInTransaction } from "../../../server/preparation.js"
import { parsePreparationInput } from "../../../src/shared/campaign/preparation.js"
import { advanceCalendar, formatCalendarDate, parseCampaignCalendar } from "../../../src/shared/campaign/preparationCalendar.js"

type Context = { params?: Promise<{ campaignId?: string }> }

export async function access(request: Request, context?: Context) {
 const { user } = await requireSession(request)
 const campaignId = (await context?.params)?.campaignId
 if (!campaignId) throw new ApiError(400, "CAMPAIGN_REQUIRED", "Informe a campanha.")
 const campaign = await prisma.campaign.findUnique({
   where: { id: campaignId },
   select: { ownerId: true, members: { where: { userId: user.id, status: "ACTIVE" }, select: { role: true } } },
 })
 const master = campaign?.ownerId === user.id || campaign?.members.some(member => member.role === "MASTER") === true
 if (!campaign || (!master && !campaign.members.length)) throw new ApiError(403, "CAMPAIGN_DENIED", "Campanha indisponível.")
 return { campaignId, userId: user.id, master }
}

async function readClock(campaignId: string, master: boolean) {
 const settings = await prisma.campaignPreparationClock.findUnique({
   where: { campaignId },
   include: { calendar: { select: { id: true, campaignId: true, kind: true, archived: true, revision: true, data: true } } },
 })
 if (!master && !settings?.shared) return { clock: null }
 const entry = settings?.calendar
 const calendar = entry?.kind === "calendar" && entry.campaignId === campaignId && !entry.archived
   ? parseCampaignCalendar((entry.data as { calendar?: unknown } | null)?.calendar)
   : undefined
 const date = calendar ? formatCalendarDate(calendar) : null
 if (!master) return { clock: date ? { date } : null }
 return { clock: date && entry && settings ? { date, id: entry.id, revision: entry.revision, shared: settings.shared } : null }
}

export async function GET(request: Request, context?: Context) {
 try {
   const { campaignId, master } = await access(request, context)
   const response = jsonResponse(await readClock(campaignId, master))
   response.headers.set("Cache-Control", "private, no-store")
   return response
 } catch (error) { return handleApiError(error) }
}

export async function PATCH(request: Request, context?: Context) {
 try {
   const { campaignId, userId, master } = await access(request, context)
   if (!master) throw new ApiError(403, "MASTER_REQUIRED", "Somente o mestre pode alterar o calendário.")
   const input = await readJsonObject(request)

   if (input.action === "configure") {
     const { calendarId, shared } = input
     if (typeof shared !== "boolean" || (calendarId !== null && typeof calendarId !== "string")) {
       throw new ApiError(400, "INVALID_CLOCK", "Selecione um calendário e sua visibilidade.")
     }
     if (calendarId === null) {
       await prisma.campaignPreparationClock.deleteMany({ where: { campaignId } })
     } else {
       const entry = await prisma.campaignPreparationEntry.findFirst({ where: { id: calendarId, campaignId, kind: "calendar", archived: false } })
       if (!entry || !parsePreparationInput(entry)?.data.calendar) throw new ApiError(400, "INVALID_CALENDAR", "Escolha um calendário ativo e configurado.")
       await prisma.campaignPreparationClock.upsert({
         where: { campaignId },
         create: { campaignId, calendarId, shared },
         update: { calendarId, shared },
       })
     }
   } else if (input.action === "advance") {
     const { id, revision, minutes } = input
     if (typeof id !== "string" || typeof revision !== "number" || !Number.isSafeInteger(revision) ||
       typeof minutes !== "number" || !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 5256000) {
       throw new ApiError(400, "INVALID_TIME", "Informe um avanço de tempo válido.")
     }
     await prisma.$transaction(async tx => {
       const selected = await tx.campaignPreparationClock.findUnique({ where: { campaignId }, select: { calendarId: true } })
       const entry = selected?.calendarId === id
         ? await tx.campaignPreparationEntry.findFirst({ where: { id, campaignId, kind: "calendar", archived: false, revision } })
         : null
       const record = entry && parsePreparationInput(entry)
       if (!record?.data.calendar) throw new ApiError(409, "CALENDAR_CONFLICT", "O calendário mudou. Atualize antes de tentar novamente.")
       const before = record.data.calendar.currentMinute
       let advanced: ReturnType<typeof advanceCalendar>
       try { advanced = advanceCalendar(record.data.calendar, minutes) }
       catch { throw new ApiError(400, "INVALID_TIME", "Avanço de tempo inválido.") }
       record.data.calendar = advanced.calendar
       await savePreparationInTransaction(tx, campaignId, userId, record, id, revision)
       await advanceWorldTime(tx,campaignId,id,before,advanced.calendar.currentMinute,advanced.crossed)
     })
   } else {
     throw new ApiError(400, "INVALID_ACTION", "Ação inválida.")
   }
   return jsonResponse(await readClock(campaignId, true))
 } catch (error) { return handleApiError(error) }
}
