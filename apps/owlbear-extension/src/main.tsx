import { normalizeCreatureWear, type WearRequest } from "../../web/src/shared/creatures/creatureWear"
import { PreparedEncountersPanel } from "./PreparedEncountersPanel"
import { launchPreparedPhase, type PreparedOwlbearRun } from "./launchPreparedPhase"
import { playerInitiativeEntry } from "../../web/src/models/initiative/playerInitiativeEntry"
import type { EncounterPhase } from "../../web/src/shared/campaign/preparation"
import { getExperienceProgress } from "../../web/src/models/characters/characterExperience"
import { normalizeCampaignProgressionSettings } from "../../web/src/shared/progression/campaignProgression"
import { NativeSessionToolsHost, type SessionToolsArea } from "./NativeSessionToolsHost"
import type { SessionRuntimeContextValue } from "../../web/src/features/session-runtime/SessionRuntimeProvider"
import { CreatureSpawner } from "./CreatureSpawner"
import { OwlbearDisconnectedScreen } from "./OwlbearDisconnectedScreen"
import { CreatureInitiativeAddButtons } from "./CreatureInitiativeAddButtons"
import { spawnCompendiumTokens } from "./spawnCreatureTokens"
import { importInitiativeTokens, type InitiativeTokenImportState } from "./importInitiativeTokens"
import { ROOM_SESSION_METADATA, readRoomBinding, accountStorageKey, characterStorageKey, readRememberedAccount, shouldOpenDicePopover, type RoomSessionBinding } from "./connectionPreferences"
import type { Spell } from "../../web/src/models/magic/spells/Spell"
import { MagicProvider } from "../../web/src/contexts/magicContext"
import { CreatureQuickSheet, quickSheetFromCompendiumCreature } from "../../web/src/features/creatures/CreatureQuickSheet"
import type { CompendiumCreature } from "../../web/src/models/creatures/CompendiumCreature"
import { CreatureTokenInspector } from "./CreatureTokenInspector"
import { InitiativeWindowHandle } from "./InitiativeWindowHandle"
import { changeInitiativeWindow, normalizeInitiativeWindow, readInitiativeWindow, initiativeWindowKey, type InitiativeWindowLayout, type InitiativeWindowChange } from "./initiativeWindow"
import { OwlbearInitiativeStrip } from "./OwlbearInitiativeStrip"
import { useActiveInitiativeTokenMarker } from "./activeInitiativeToken"
import { createCreatureInitiativeEntries } from "../../web/src/models/initiative/creatureInitiativeEntries"
import { getCreatureEffectiveInitiative } from "../../web/src/models/creatures/CreatureCombatRuntime"
import type { InitiativeEntry } from "../../web/src/models/initiative/Initiative"
import { setRuntimeCustomSystemOverride } from "../../web/src/lib/customSystems/creationCustomSystemsBridge"
import { findOwlbearInitiativeCreature, resolveOwlbearSpellDefinitions } from "./owlbearSpellCatalog"
import { filterAssociationChoices } from "./associationSearch"
import { createInitiativeSession, normalizeInitiativeSession, type InitiativeSession } from "../../web/src/models/initiative/Initiative"
import { readSelectedToken, readTokenCharacterLink, setTokenCharacterLink, readOwnedTokenCreatureLink, setTokenCreatureLink, readTokenCompendiumCreature, TOKEN_COMPENDIUM_CREATURE_METADATA, TOKEN_CREATURE_METADATA } from "./tokenCharacterLink"
import { SessionDicePanel, type DiceHistoryEntry } from "./SessionDicePanel"
import { SessionTransport } from "@dnd-manager/session-client/transport"
import { NativeCharacterSheetHost, hydrateOwlbearCharacter } from "./NativeCharacterSheetHost"
import { formatCharacterClassSummary } from "../../web/src/lib/characterClassSummary"
import { publishServerDiceRoll, publishServerActionRoll, CREATURE_ROLL_REQUEST_EVENT } from "../../web/src/lib/diceRoller"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import OBR, { buildImage } from "@owlbear-rodeo/sdk"
import { CharacterSheetDerivedTile } from "@dnd-manager/game-ui/character-sheet-fields"
import { SharedCharacterTabs } from "@dnd-manager/game-ui/shared-character-tabs"
import { SharedSessionHp } from "@dnd-manager/game-ui/shared-session-hp"
import { CharacterSheetLayout } from "@dnd-manager/game-ui/character-sheet-layout"
import { CharacterSheetHeader } from "@dnd-manager/game-ui/character-sheet-header"
import { CharacterSheetStatGrid } from "@dnd-manager/game-ui/character-sheet-stat-grid"
import { sendCharacterSheetOperation } from "@dnd-manager/session-client/character-sheet-operations"
import "./style.css"

const ASSOC_CHANNEL = "dnd-manager:owlbear-association-v1"
const ASSOC_POPOVER_ID = "com.dnd-manager.owlbear/character-selector"
const isAssociatePopover = new URLSearchParams(window.location.search).get("panel") === "associate"
const DICE_CHANNEL = "dnd-manager:owlbear-dice-v1"
const DICE_POPOVER_ID = "com.dnd-manager.owlbear/dice-popover"
const isDicePopover = new URLSearchParams(window.location.search).get("panel") === "dice"
const INITIATIVE_CHANNEL = "dnd-manager:owlbear-initiative-v1"
const INITIATIVE_POPOVER_ID = "com.dnd-manager.owlbear/initiative-popover"
const isInitiativePopover = new URLSearchParams(window.location.search).get("panel") === "initiative"
const initiativeBridgeId = new URLSearchParams(window.location.search).get("bridge") || crypto.randomUUID()
const initiativeChannelName = INITIATIVE_CHANNEL + ":" + initiativeBridgeId
const origin = (import.meta.env.VITE_DND_MANAGER_URL || "https://dnd-magic-manager.vercel.app").replace(/\/$/, "")
type Session = { id: string; name: string; role: "MASTER" | "PLAYER" }
type RuntimeCharacter = { characterId: string; ownerUserId?: string; active?: boolean; character?: Record<string, unknown> }
type RuntimeHp = { characterId: string; current: number; max: number; temporary: number; currentMax: number; attributes?: Record<string, number>; hitDice?: Record<string, {current: number; max: number}>; stats?: { exhaustion?: number; inspiration?: boolean; initiativeAdjustment?: number; armorClassAdjustment?: number } }
type AbilityState = { characterId: string; character: Record<string, unknown> }
function readTokenWearInstance(token: { id: string; metadata: Record<string, unknown> }): string | undefined {
 const catalog = readTokenCompendiumCreature(token.metadata)
 return catalog?.tokenId === token.id && typeof catalog.instanceId === "string" ? catalog.instanceId : undefined
}

const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
const numeric = (value: unknown): string => typeof value === "number" && Number.isFinite(value) ? String(value) : "—"
function App() {
 const [ready, setReady] = useState(false)
 const [roomId, setRoomId] = useState("")
 const [owlbearRole, setOwlbearRole] = useState<"GM"|"PLAYER">("PLAYER")
 const [roomBinding, setRoomBinding] = useState<RoomSessionBinding|null>(null)
 const [accountUserId, setAccountUserId] = useState("")
 const [bindingChoice, setBindingChoice] = useState("")
 const [bindingBusy, setBindingBusy] = useState(false)
 const accountGeneration = useRef(0)
 const restoreAllowed = useRef(true)
 const connectionGeneration = useRef(0)
 const restoredSelectionKey = useRef("")
 const dedicatedDiceRequests = useRef(new Set<string>())

 const [connected, setConnected] = useState(false)
 const [loginPending, setLoginPending] = useState(false)
 const [restoringAccount, setRestoringAccount] = useState(false)
 const accountGrantRequest = useRef<(token:string) => void>(() => {})
 const authCleanup = useRef<(() => void) | null>(null)
 useEffect(() => () => authCleanup.current?.(), [])
 const [sessions, setSessions] = useState<Session[]>([])
 const [sessionId, setSessionId] = useState("")
 const [role, setRole] = useState("")
 const [status, setStatus] = useState("Desconectado")
 const [characters, setCharacters] = useState<Record<string, RuntimeCharacter>>({})
 const [abilities, setAbilities] = useState<Record<string, AbilityState>>({})
 const [hp, setHp] = useState<Record<string, RuntimeHp>>({})
 const [conditions, setConditions] = useState<Record<string, Record<string, unknown>>>({})
 const [runtimeConfig, setRuntimeConfig] = useState<Record<string, unknown> | null>(null)
 const [spellLibrary, setSpellLibrary] = useState<Record<string, unknown>[]>([])
 const [creatureRollError, setCreatureRollError] = useState("")
 const [companionsById, setCompanionsById] = useState<SessionRuntimeContextValue["companionsById"]>({})
 const [inventoryState, setInventoryState] = useState<Record<string, unknown> | null>(null)
 const [selectedId, setSelectedId] = useState("")
 const [associationState, setAssociationState] = useState<{sessionId:string;connected:boolean;characters:{id:string;name:string}[];role?:string;creatures?:{id:string;name:string;hp?:number;maxHp?:number;armorClass?:number}[];catalog?:{id:string;name:string}[]}>({sessionId:"",connected:false,characters:[],creatures:[],catalog:[]})
 const [associationChoice,setAssociationChoice] = useState("")
 const [associationSearch,setAssociationSearch] = useState("")
 const [associationKind,setAssociationKind] = useState<"character"|"creature"|"catalog">("character")
 const [associationError,setAssociationError] = useState("")
 const [associationBusy,setAssociationBusy] = useState(false)
 const assocChannel = useRef<BroadcastChannel|null>(null)
 const associationSnapshot = useRef({sessionId:"",connected:false,characters:[] as {id:string;name:string}[],role:"",catalog:[] as {id:string;name:string}[],creatures:[] as {id:string;name:string;hp?:number;maxHp?:number;armorClass?:number}[]})
 const [compendiumCreatures,setCompendiumCreatures] = useState<CompendiumCreature[]>([])
 const [pendingCreatureAdd,setPendingCreatureAdd] = useState<{tokenId:string;entryId:string;sessionId:string;revision:number}|null>(null)
 const [initiativeState,setInitiativeState] = useState<Record<string,unknown>|null>(null)
 const sessionSpells = useMemo(() => resolveOwlbearSpellDefinitions(runtimeConfig, spellLibrary), [runtimeConfig, spellLibrary])
 const serverSpellIndexes = useMemo<ReadonlySet<string>>(() => {
   const raw: unknown = asRecord(runtimeConfig?.config).spells
   const entries: unknown[] = Array.isArray(raw) ? raw : []
   return new Set<string>(entries.flatMap((entry): string[] => {
     const index = asRecord(entry).index
     return typeof index === "string" && index.trim() ? [index.trim()] : []
   }))
 }, [runtimeConfig])
 useEffect(() => {
   const config = asRecord(runtimeConfig?.config)
   setRuntimeCustomSystemOverride(Array.isArray(config.customSystems) ? config.customSystems as never : null)
   return () => setRuntimeCustomSystemOverride(null)
 }, [runtimeConfig])
 const availableCreatures = useMemo(() => {
   const official = Array.isArray(asRecord(runtimeConfig?.config).creatureCompendium)
     ? asRecord(runtimeConfig?.config).creatureCompendium as CompendiumCreature[] : []
   return [...new Map([...compendiumCreatures, ...official].map(creature => [creature.id, creature])).values()]
 }, [compendiumCreatures, runtimeConfig])
 const [selectedToken, setSelectedToken] = useState<{id:string;name:string;link:{sessionId:string;characterId:string}|null;creatureLink:{sessionId:string;entryId:string}|null;catalogId:string|null;catalogSessionId:string|null;wearInstanceId?:string}|null>(null)
 const [tokenLinkError, setTokenLinkError] = useState("")
 const [activeArea, setActiveArea] = useState<"sheet" | "dice" | "compendium" | SessionToolsArea>(isDicePopover ? "dice" : "sheet")
 const activeAreaRef = useRef(activeArea)
 activeAreaRef.current = activeArea
 const [rollHistory, setRollHistory] = useState<DiceHistoryEntry[]>([])
 const characterNames = useMemo(() => Object.fromEntries(Object.values(characters).map(entry => [
   entry.characterId, String(asRecord(abilities[entry.characterId]?.character ?? entry.character).name ?? "").trim(),
 ])), [characters, abilities])
 const [sharedDice, setSharedDice] = useState<{connected:boolean; selectedCharacterId?:string; history:DiceHistoryEntry[]; characterNames?:Record<string,string>;canAdjust?:boolean}>({connected:false,history:[]})
 const diceChannel = useRef<BroadcastChannel | null>(null)
 const currentDiceState = useRef({connected:false,selectedCharacterId:undefined as string|undefined,history:[] as DiceHistoryEntry[],characterNames:{} as Record<string,string>,canAdjust:false})
 const [tokenImportState, setTokenImportState] = useState<InitiativeTokenImportState>({busy:false,message:"",error:""})
 const tokenImportBusy = useRef(false)
 const [sharedInitiative, setSharedInitiative] = useState<{session:InitiativeSession|null;role:string;connected:boolean;rollingEnabled:boolean;tokenImport?:InitiativeTokenImportState;layout?:InitiativeWindowLayout}>({session:null,role:"",connected:false,rollingEnabled:true})
 const initiativeChannel = useRef<BroadcastChannel|null>(null)
 const initiativeBridge = useRef<{session:InitiativeSession|null;role:string;connected:boolean;rollingEnabled:boolean;tokenImport:InitiativeTokenImportState;bringTokens:(hidden:boolean,entryId?:string)=>void;resolveBonus:(entry:InitiativeEntry)=>number}>({
   session:null,role:"",connected:false,rollingEnabled:true,tokenImport:tokenImportState,bringTokens:()=>{},resolveBonus:entry=>entry.initiativeBonus,
 })
 const initiativeLayout = useRef<InitiativeWindowLayout|null>(null)
 const initiativeLayoutStorageKey = useRef("")
 const initiativeWindowRequest = useRef<(change:InitiativeWindowChange)=>void>(()=>{})
 const initiativePopoverOpening = useRef(false)
 const openInitiativePopover = useCallback(async (change?:InitiativeWindowChange) => {
   if(isInitiativePopover||isAssociatePopover||isDicePopover||initiativePopoverOpening.current)return
   initiativePopoverOpening.current=true
   try {
     const [width,height]=await Promise.all([OBR.viewport.getWidth(),OBR.viewport.getHeight()])
     const bounds={width,height},key=initiativeWindowKey(roomId,accountUserId)
     if(initiativeLayoutStorageKey.current!==key||!initiativeLayout.current){
       try{initiativeLayout.current=readInitiativeWindow(localStorage,key,bounds)}
       catch{initiativeLayout.current=normalizeInitiativeWindow(null,bounds)}
       initiativeLayoutStorageKey.current=key
     }
     const layout=change?changeInitiativeWindow(initiativeLayout.current,change,bounds):normalizeInitiativeWindow(initiativeLayout.current,bounds)
     initiativeLayout.current=layout
     try{localStorage.setItem(key,JSON.stringify(layout))}catch{}
     await OBR.popover.open({
       id:INITIATIVE_POPOVER_ID,url:"/?panel=initiative&bridge="+encodeURIComponent(initiativeBridgeId),
       width:layout.width,height:layout.minimized?52:layout.height,
       hidePaper:true,marginThreshold:0,
       anchorReference:"POSITION",anchorPosition:{left:layout.x,top:layout.y},
       anchorOrigin:{horizontal:"LEFT",vertical:"TOP"},transformOrigin:{horizontal:"LEFT",vertical:"TOP"},
       disableClickAway:true,
     })
     initiativeChannel.current?.postMessage({type:"layout",value:layout})
   } catch(error) {setError("Não foi possível abrir a iniciativa no mapa: "+String(error))}
   finally {initiativePopoverOpening.current=false}
 },[roomId,accountUserId])
 initiativeWindowRequest.current=change=>{void openInitiativePopover(change)}
 useEffect(() => {
   if(isAssociatePopover || isDicePopover)return
   const channel=new BroadcastChannel(initiativeChannelName)
   initiativeChannel.current=channel
   channel.onmessage=event=>{
     const message=asRecord(event.data)
     if(isInitiativePopover){
       if(message.type==="state")setSharedInitiative(message.value as typeof sharedInitiative)
       if(message.type==="layout")setSharedInitiative(previous=>({...previous,layout:message.value as InitiativeWindowLayout}))
       return
     }
     if(message.type==="authorize-account"&&typeof message.token==="string"){accountGrantRequest.current(message.token);return}
     const current=initiativeBridge.current
     if(message.type==="request-state"){
       channel.postMessage({type:"state",value:{
         session:current.session,role:current.role,connected:current.connected,rollingEnabled:current.rollingEnabled,tokenImport:current.tokenImport,layout:initiativeLayout.current??undefined,
       }})
       return
     }
     if(message.type==="window-change"&&current.connected){initiativeWindowRequest.current(message.change as InitiativeWindowChange);return}
     if(current.role!=="MASTER"||!current.connected||!socket.current)return
     if(message.type==="bring-tokens"){
       current.bringTokens(message.hidden===true,typeof message.entryId==="string"?message.entryId:undefined)
     }else if(message.type==="initialize"){
       if(!current.session)socket.current.sendRaw(JSON.stringify({type:"session.initiative.initialize",session:createInitiativeSession("Combate da sessão")}))
     }else if(message.type==="operation" && current.session){
       const operation=asRecord(message.operation)
       if(typeof operation.type==="string")socket.current.sendRaw(JSON.stringify({type:"session.initiative.operation",operation}))
     }else if(message.type==="roll"&&current.session&&current.rollingEnabled){
       const entry=current.session.entries.find(candidate=>candidate.id===message.entryId)
       if(!entry)return
       const initiativeBonus=current.resolveBonus(entry)
       if(!Number.isFinite(initiativeBonus))return
       socket.current.sendRaw(JSON.stringify({type:"session.initiative.operation",operation:{
         type:"initiative.entry.update",characterId:"session",entryId:entry.id,
         patch:{initiativeBonus,initiative:Math.floor(Math.random()*20)+1+initiativeBonus},
       }}))
     }
   }
   if(isInitiativePopover)channel.postMessage({type:"request-state"})
   return()=>{channel.close();if(initiativeChannel.current===channel)initiativeChannel.current=null}
 },[])
 useEffect(()=>{
   if(!ready || status!=="Conectado à sessão"||isInitiativePopover||isDicePopover||isAssociatePopover)return
   void openInitiativePopover()
 },[ready,status,openInitiativePopover])
 const popoverOpening = useRef(false)
 const openDicePopover = useCallback(async () => {
   if(isDicePopover || popoverOpening.current)return
   popoverOpening.current=true
   try {
     await OBR.popover.open({
       id: DICE_POPOVER_ID,
       url: "/?panel=dice",
       width: 440,
       height: 590,
       anchorReference: "POSITION",
       anchorPosition: {left: window.screen.availWidth - 16, top: window.screen.availHeight - 16},
       anchorOrigin: {horizontal: "RIGHT", vertical: "BOTTOM"},
       transformOrigin: {horizontal: "RIGHT", vertical: "BOTTOM"},
       disableClickAway: true,
     })
   } catch (error) { setError("Não foi possível abrir o rolador separado: " + String(error)) }
   finally { popoverOpening.current=false }
 }, [])
 useEffect(() => {
   if(!roomId||isInitiativePopover||isAssociatePopover)return
   const channel = new BroadcastChannel(DICE_CHANNEL + ":" + roomId)
   diceChannel.current = channel
   channel.onmessage = event => {
     const message=event.data as Record<string,unknown>
     if(isDicePopover){
       if(message.type==="state")setSharedDice(message.value as typeof sharedDice)
       if(message.type==="result"){
         const entry=message.entry as DiceHistoryEntry
         if(entry?.result?.id)setSharedDice(prev=>({...prev,history:prev.history.some(v=>v.result.id===entry.result.id)?prev.history:[entry,...prev.history].slice(0,60)}))
       }
     }else{
       if(message.type==="authorize-account"&&typeof message.token==="string"){accountGrantRequest.current(message.token);return}
       if(message.type==="request-state")channel.postMessage({type:"state",value:currentDiceState.current})
       if(message.type==="adjust-roll" && message.request && currentDiceState.current.connected && socket.current){
         const old=currentDiceState.current.history.find(entry=>entry.result.id===asRecord(message.request).rollId)
         if(old)dedicatedDiceRequests.current.add(old.result.requestId)
         socket.current.sendRaw(JSON.stringify({type:"session.roll.adjust",request:message.request}))
       }
       if(message.type==="roll" && message.request && currentDiceState.current.connected && socket.current){
         if(dedicatedDiceRequests.current.size>200)dedicatedDiceRequests.current.clear()
         dedicatedDiceRequests.current.add(String(asRecord(message.request).requestId))
         socket.current.sendRaw(JSON.stringify({type:"session.dice.roll",request:message.request}))
       }
     }
   }
   if(isDicePopover) channel.postMessage({type:"request-state"})
   return ()=>{channel.close();if(diceChannel.current===channel)diceChannel.current=null}
 }, [roomId])
 useEffect(()=>{
   if(isDicePopover||isInitiativePopover||isAssociatePopover)return
   currentDiceState.current={connected:status==="Conectado à sessão",selectedCharacterId:selectedId||undefined,history:rollHistory,characterNames,canAdjust:role==="MASTER"}
   diceChannel.current?.postMessage({type:"state",value:currentDiceState.current})
 },[status,selectedId,rollHistory,characterNames,role])
 const [sheetMode, setSheetMode] = useState<"play" | "configuration">("play")
 const [error, setError] = useState("")
 useEffect(()=>{
   if(!error)return
   const timeout=window.setTimeout(()=>setError(""),8000)
   return()=>window.clearTimeout(timeout)
 },[error])
 const grant = useRef<string | null>(null)
 const socket = useRef<SessionTransport | null>(null)
 const sceneGeneration = useRef(0)
 const initiativeSnapshotRef = useRef<Record<string,unknown>|null>(null)
 const initiativeWaiters = useRef(new Set<(state:Record<string,unknown>|null,error?:Error)=>void>())

 useEffect(() => {
   if(isDicePopover||isAssociatePopover||isInitiativePopover)return
   const forward=(event:Event)=>{
     const request=(event as CustomEvent).detail
     if(!request || status!=="Conectado à sessão" || role!=="MASTER"){
       setCreatureRollError("Conjuração indisponível: conecte-se como mestre à sessão.")
       return
     }
     setCreatureRollError("")
     if(!socket.current?.sendRaw(JSON.stringify({type:"session.creature.roll",request})))
       setCreatureRollError("Não foi possível enviar a rolagem da criatura.")
   }
   window.addEventListener(CREATURE_ROLL_REQUEST_EVENT,forward)
   return()=>window.removeEventListener(CREATURE_ROLL_REQUEST_EVENT,forward)
 },[status,role])
 useEffect(() => {
   if (!ready) return
   let active = true
   const id = OBR.room.id
   setRoomId(id)
   const updateBinding = (metadata: Record<string, unknown>) => {
     if (active) setRoomBinding(readRoomBinding(metadata[ROOM_SESSION_METADATA], id))
   }
   void OBR.room.getMetadata().then(updateBinding).catch(error => setError("Não foi possível ler a sala: " + String(error)))
   void OBR.player.getRole().then(value => { if(active)setOwlbearRole(value) })
   const stopRoom = OBR.room.onMetadataChange(updateBinding)
   const stopPlayer = OBR.player.onChange(player => { if(active)setOwlbearRole(player.role) })
   return () => { active=false; stopRoom(); stopPlayer() }
 }, [ready])
 useEffect(() => { let active = true; OBR.onReady(() => { if (active) setReady(true) }); return () => { active = false } }, [])
 useEffect(() => {
   if (!ready || !connected || isDicePopover || isAssociatePopover || isInitiativePopover) return
   const id = "com.dnd-manager.owlbear/associate-character"
   void OBR.contextMenu.create({
     id,
     icons: [{
       icon: "/icon.svg",
       label: "D&D Manager · Associar ficha ao token",
       filter: { min: 1, max: 1, every: [{key: "type", value: "IMAGE"}] },
     }],
     async onClick(context) {
       const token = context.items[0]
       if (!token) return
       setSelectedToken({
         id: token.id, name: token.name,
         link: readTokenCharacterLink(token.metadata),creatureLink:readOwnedTokenCreatureLink(token,await OBR.scene.items.getItems()),catalogId:String(readTokenCompendiumCreature(token.metadata)?.creatureId??"")||null,catalogSessionId:String(readTokenCompendiumCreature(token.metadata)?.sessionId??"")||null,wearInstanceId:readTokenWearInstance(token),
       })
       void OBR.popover.open({
         id: ASSOC_POPOVER_ID,
         url: "/?panel=associate&tokenId=" + encodeURIComponent(token.id),
         width: 360, height: 340,
         anchorReference: "ELEMENT", anchorOrigin: {horizontal:"RIGHT",vertical:"TOP"},
         transformOrigin: {horizontal:"RIGHT",vertical:"TOP"},
         disableClickAway: true,
       }).catch(error=>setTokenLinkError(String(error)))
     },
   })
   return () => { void OBR.contextMenu.remove(id) }
 }, [ready,connected])
 useEffect(() => {
   if (!ready || isDicePopover || isInitiativePopover) return
   let active = true, selectionGeneration = 0
   const update = async () => {
     const generation=++selectionGeneration
     try {
       const token = await readSelectedToken()
       const sceneItems=await OBR.scene.items.getItems()
       if (!active || generation!==selectionGeneration) return
       setSelectedToken(token ? {id:token.id,name:token.name,link:readTokenCharacterLink(token.metadata),creatureLink:readOwnedTokenCreatureLink(token,sceneItems),catalogId:String(readTokenCompendiumCreature(token.metadata)?.creatureId??"")||null,catalogSessionId:String(readTokenCompendiumCreature(token.metadata)?.sessionId??"")||null,wearInstanceId:readTokenWearInstance(token)} : null)
     } catch (e) { if (active) setTokenLinkError(String(e)) }
   }
   void update()
   const stop = OBR.player.onChange(() => void update())
   const stopItems = OBR.scene.items.onChange(() => void update())
   return () => { active = false;stop();stopItems() }
 }, [ready])
 useEffect(() => {
   if (!sessionId || !selectedToken?.link || selectedToken.link.sessionId !== sessionId) return
   const linkedId = selectedToken.link.characterId
   if (characters[linkedId]?.active !== false && (characters[linkedId]?.character || abilities[linkedId]))
     setSelectedId(linkedId)
 }, [sessionId,selectedToken?.id,selectedToken?.link?.characterId,selectedToken?.link?.sessionId,characters,abilities])
 const saveTokenLink = useCallback(async (remove = false) => {
   if (!selectedToken || !sessionId) return
   if (!remove && !selectedId) return
   try {
     setTokenLinkError("")
     await setTokenCharacterLink(selectedToken.id, remove ? null : {sessionId,characterId:selectedId})
     setSelectedToken(prev => prev?.id===selectedToken.id ? {...prev,link: remove ? null : {sessionId,characterId:selectedId},creatureLink:null} : prev)
   } catch (e) {setTokenLinkError("Não foi possível alterar o vínculo: " + String(e))}
 },[selectedToken,sessionId,selectedId])
 useEffect(()=>{
   if(!roomId||isDicePopover||isInitiativePopover)return
   const channel=new BroadcastChannel(ASSOC_CHANNEL + ":" + roomId)
   assocChannel.current=channel
   channel.onmessage=event=>{
     const message=event.data as Record<string,unknown>
     if(isAssociatePopover){
       if(message.type==="state"){
         const state=message.value as typeof associationState
         setAssociationState(state)
       }
     } else if(message.type==="authorize-account"&&typeof message.token==="string") {
       accountGrantRequest.current(message.token)
     } else if(message.type==="request-state") {
       channel.postMessage({type:"state",value:associationSnapshot.current})
       if(associationSnapshot.current.role==="MASTER" && grant.current){
         void fetch(origin+"/api/owlbear?op=creature-compendium&sessionId="+encodeURIComponent(associationSnapshot.current.sessionId),{headers:{Authorization:"Bearer "+grant.current},credentials:"omit"})
           .then(async response=>{if(!response.ok)throw Error("HTTP "+response.status);return response.json() as Promise<{creatures:CompendiumCreature[]}>})
           .then(data=>setCompendiumCreatures(Array.isArray(data.creatures)?data.creatures:[]))
           .catch(error=>setError("Compêndio indisponível: "+String(error)))
       }
     }
   }
   if(isAssociatePopover)channel.postMessage({type:"request-state"})
   return()=>{channel.close();if(assocChannel.current===channel)assocChannel.current=null}
 },[roomId])
 useEffect(()=>{
   if(isDicePopover||isAssociatePopover||isInitiativePopover)return
   associationSnapshot.current={
     sessionId,connected:status==="Conectado à sessão",role,
     catalog:role==="MASTER"?compendiumCreatures.map(c=>({id:c.id,name:c.name})):[],
     creatures:role==="MASTER"? (Array.isArray(asRecord(initiativeState?.session).entries)? asRecord(initiativeState?.session).entries as Record<string,unknown>[]:[])
       .filter(entry=>entry.sourceType==="monster"||entry.sourceType==="npc"||entry.sourceType==="custom")
       .map(entry=>({id:String(entry.id),name:String(entry.customName??entry.realName??entry.name),hp:typeof entry.currentHp==="number"?entry.currentHp:undefined,maxHp:typeof entry.maxHp==="number"?entry.maxHp:undefined,armorClass:typeof entry.armorClass==="number"?entry.armorClass:undefined})) : [],
     characters:Object.values(characters)
       .filter(c=>c.active!==false&&(c.character||abilities[c.characterId]))
       .map(c=>({id:c.characterId,name:String(asRecord(abilities[c.characterId]?.character??c.character).name??c.characterId)})),
   }
   assocChannel.current?.postMessage({type:"state",value:associationSnapshot.current})
 },[sessionId,status,role,initiativeState,compendiumCreatures,characters,abilities])
 const associationChoices = associationKind === "creature"
   ? associationState.creatures ?? []
   : associationKind === "catalog"
     ? associationState.catalog ?? []
     : associationState.characters
 const associationResults = filterAssociationChoices(associationChoices, associationSearch)
 const associationTokenId=new URLSearchParams(window.location.search).get("tokenId")??""
 const submitAssociation=useCallback(async(remove:boolean)=>{
   if(!associationTokenId||!associationState.connected||!associationState.sessionId)return
   if(!remove&&!(associationKind==="creature"&&associationState.role==="MASTER"?associationState.creatures?.some(c=>c.id===associationChoice):associationKind==="catalog"&&associationState.role==="MASTER"?associationState.catalog?.some(c=>c.id===associationChoice):associationState.characters.some(c=>c.id===associationChoice)))return
   setAssociationBusy(true);setAssociationError("")
   try{
     if(remove){ await OBR.scene.items.updateItems([associationTokenId],items=>{for(const item of items){item.metadata["com.dnd-manager.owlbear/creature-link"]=null;item.metadata["com.dnd-manager.owlbear/character-link"]=null;item.metadata[TOKEN_COMPENDIUM_CREATURE_METADATA]=null}}) }
     else if(associationKind==="catalog")await OBR.scene.items.updateItems([associationTokenId],items=>{for(const item of items){item.metadata[TOKEN_COMPENDIUM_CREATURE_METADATA]={sessionId:associationState.sessionId,creatureId:associationChoice};item.metadata["com.dnd-manager.owlbear/creature-link"]=null;item.metadata["com.dnd-manager.owlbear/character-link"]=null}})
     else if(associationKind==="creature")await setTokenCreatureLink(associationTokenId,{sessionId:associationState.sessionId,entryId:associationChoice})
     else {await setTokenCharacterLink(associationTokenId,{sessionId:associationState.sessionId,characterId:associationChoice});await setTokenCreatureLink(associationTokenId,null)}
     await OBR.popover.close(ASSOC_POPOVER_ID)
   }catch(error){setAssociationError(String(error))}
   finally{setAssociationBusy(false)}
 },[associationTokenId,associationState,associationChoice,associationKind])
 const recordDiceResult = (entry: DiceHistoryEntry) => {
   if (!entry.result || typeof entry.result.id !== "string") return
   const previous = currentDiceState.current.history
   const history = previous.some(item => item.result.id === entry.result.id)
     ? previous.map(item => item.result.id === entry.result.id ? entry : item)
     : [entry, ...previous].slice(0, 60)
   currentDiceState.current = { ...currentDiceState.current, history }
   setRollHistory(history)
   // The popover can be mounting; on its handshake this first roll is replayed.
   diceChannel.current?.postMessage({type:"state",value:currentDiceState.current})
 }
 const disconnect = useCallback(() => {
   connectionGeneration.current++
   setPendingCreatureAdd(null)
   restoredSelectionKey.current=""
   for(const notify of initiativeWaiters.current)notify(null,new Error("A conexão da sessão foi alterada."))
   initiativeSnapshotRef.current=null
   if(!isAssociatePopover&&!isDicePopover&&!isInitiativePopover)void OBR.popover.close(INITIATIVE_POPOVER_ID).catch(()=>{})
   socket.current?.disconnect()
   socket.current = null
   setCompanionsById({}); setCharacters({}); setAbilities({}); setHp({}); setConditions({}); setRuntimeConfig(null); setSpellLibrary([]); setCreatureRollError(""); setInventoryState(null);setInitiativeState(null);setCompendiumCreatures([]); setSelectedId(""); setRole(""); setRollHistory([]); currentDiceState.current={connected:false,selectedCharacterId:undefined,history:[],characterNames:{},canAdjust:false}; setStatus("Desconectado")
   diceChannel.current?.postMessage({type:"state",value:currentDiceState.current})
   initiativeChannel.current?.postMessage({type:"state",value:{session:null,role:"",connected:false,rollingEnabled:false}})
   assocChannel.current?.postMessage({type:"state",value:{sessionId:"",connected:false,characters:[],creatures:[],catalog:[]}})
 }, [])
 useEffect(() => () => { socket.current?.disconnect() }, [])
 const api = useCallback(async <T,>(path: string): Promise<T> => {
   if (!grant.current) throw new Error("Conecte sua conta primeiro.")
   const usedGrant=grant.current
   const response = await fetch(origin + "/api/owlbear" + path, { credentials: "omit", headers: { Authorization: "Bearer " + usedGrant, Accept: "application/json" }, signal: AbortSignal.timeout(15000) })
   if (!response.ok) {
     if (response.status === 401 && grant.current===usedGrant) {
       grant.current = null
       try { localStorage.removeItem(accountStorageKey(origin)) } catch {}
       setConnected(false); setAccountUserId(""); disconnect(); setSessionId("")
     }
     if (response.status === 403 && path.startsWith("?op=connect") && grant.current===usedGrant) {
       disconnect(); setSessionId(""); setError("Acesso à sessão revogado. Peça ao mestre para conferir sua participação.")
     }
     const error = new Error(response.status === 401 ? "Autorização expirada. Reconecte sua conta." : response.status === 403 ? "Sua conta não tem acesso a esta sessão. Peça ao mestre para conferir sua participação." : response.status===400&&path.startsWith("?op=resolve-room") ? "O vínculo da sala é inválido. Peça ao mestre para vincular novamente." : "Erro da API: HTTP " + response.status) as Error & { status?: number }
     error.status = response.status
     throw error
   }
   return response.json() as Promise<T>
 }, [disconnect])
 const loadOfficialSpells = useCallback(async (indexes: readonly string[]): Promise<Spell[]> => {
   const batches: string[][] = []
   for (let start = 0; start < indexes.length; start += 100) batches.push(indexes.slice(start, start + 100))
   const pages = await Promise.all(batches.map(batch => api<{ spells: Spell[] }>(
     "?op=official-spells&indexes=" + encodeURIComponent(batch.join(",")),
   )))
   return pages.flatMap(page => page.spells)
 }, [api])
 const refreshSessions = useCallback(async () => {
   setError("")
   try {
     const result = await api<{ sessions: Session[] }>("?op=sessions")
     setSessions(result.sessions)
   } catch (e) { setError(String(e instanceof Error ? e.message : e)) }
 }, [api])
 const acceptAccount = useCallback(async (token: string) => {
   const generation = ++accountGeneration.current
   grant.current = token
   const account = await api<{ token: string; userId: string; expiresAt: number }>("?op=refresh")
   if (generation !== accountGeneration.current) return
   grant.current = account.token
   setAccountUserId(account.userId); setConnected(true); setError("")
   try { localStorage.setItem(accountStorageKey(origin), JSON.stringify(account)) } catch {}
   const result = await api<{sessions: Session[]}>("?op=sessions")
   if (generation === accountGeneration.current) setSessions(result.sessions)
 }, [api])
 useEffect(() => {
   if (!ready || isDicePopover || isAssociatePopover || isInitiativePopover) return
   let active = true, timer: ReturnType<typeof setTimeout>|undefined
   let saved
   try { saved=readRememberedAccount(localStorage,origin) } catch { return }
   if (!saved) return
   const restore = async () => {
     if(!active||!restoreAllowed.current)return
     setRestoringAccount(true)
     try { await acceptAccount(saved.token) }
     catch (error) {
       if (!active||!restoreAllowed.current) return
       if ((error as {status?:number}).status === 401) setError("Reconecte sua conta para continuar.")
       else { setError("Tentando restabelecer a conta..."); timer=setTimeout(()=>void restore(), 10000) }
     }finally{if(active)setRestoringAccount(false)}
   }
   void restore()
   return () => { active=false; if(timer)clearTimeout(timer) }
 }, [ready, acceptAccount])
 useEffect(()=>{
   if(!connected||isDicePopover||isAssociatePopover||isInitiativePopover)return
   const timer=setInterval(()=>{
     const generation=accountGeneration.current
     void api<{token:string;userId:string;expiresAt:number}>("?op=refresh").then(account=>{
       if(generation!==accountGeneration.current)return
       grant.current=account.token
       try{localStorage.setItem(accountStorageKey(origin),JSON.stringify(account))}catch{}
     }).catch(error=>{if((error as {status?:number}).status===401)setError("Reconecte sua conta para continuar.")})
   },10*60*1000)
   return()=>clearInterval(timer)
 },[connected,api])
 const changeAccount = () => {
   restoreAllowed.current=false
   accountGeneration.current++
   grant.current=null; setConnected(false); setAccountUserId(""); setSessions([]); setSessionId("")
   try { localStorage.removeItem(accountStorageKey(origin)) } catch {}
   disconnect()
 }
 const connectAccount = useCallback(() => {
   authCleanup.current?.()
   restoreAllowed.current=false
   accountGeneration.current++
   const nonce = crypto.randomUUID()
   const popup = window.open(origin + "/owlbear-connect.html?origin=" + encodeURIComponent(location.origin) + "&nonce=" + nonce, "dnd-owlbear-connect", "width=530,height=680")
   if (!popup) { setError("Permita a janela de login no navegador."); return }
   setLoginPending(true);setError("")
   const cleanup=()=>{
     clearTimeout(timeout);clearInterval(closed);window.removeEventListener("message",receive)
     setLoginPending(false);authCleanup.current=null
   }
   const timeout=setTimeout(()=>{cleanup();setError("O login expirou. Tente novamente.")},10*60*1000)
   const closed=setInterval(()=>{if(popup.closed)cleanup()},1000)
   function receive(event:MessageEvent){
     if(event.origin!==origin||event.source!==popup||event.data?.type!=="dnd-manager:owlbear-grant"||event.data.nonce!==nonce||typeof event.data.token!=="string")return
     cleanup()
     const parentChannel=isInitiativePopover?initiativeChannel.current:isAssociatePopover?assocChannel.current:isDicePopover?diceChannel.current:null
     if(parentChannel){parentChannel.postMessage({type:"authorize-account",token:event.data.token});return}
     setLoginPending(true)
     void acceptAccount(event.data.token).catch(error=>setError(String(error instanceof Error?error.message:error))).finally(()=>setLoginPending(false))
   }
   authCleanup.current=cleanup
   window.addEventListener("message",receive)
 },[acceptAccount])
 const connectSession = useCallback(async (id: string) => {
   disconnect(); const generation=connectionGeneration.current; setSessionId(id); if (!id) return
   setStatus("Autorizando sessão..."); setError("")
   try {
     const result = await api<{ token: string; baseUrl: string; role: string; clientId: string }>("?op=connect&sessionId=" + encodeURIComponent(id))
     if(generation !== connectionGeneration.current)return
     setRole(result.role)
     if(result.role==="MASTER")void api<{creatures:CompendiumCreature[]}>("?op=creature-compendium&sessionId="+encodeURIComponent(id)).then(data=>{if(generation===connectionGeneration.current)setCompendiumCreatures(Array.isArray(data.creatures)?data.creatures:[])}).catch(error=>{if(generation===connectionGeneration.current)setError("Compêndio indisponível: "+String(error))})
     void api<{spells:Record<string,unknown>[]}>("?op=homebrew-spells&sessionId="+encodeURIComponent(id))
       .then(data=>{if(generation===connectionGeneration.current)setSpellLibrary(Array.isArray(data.spells)?data.spells:[])})
       .catch(error=>console.warn("[owlbear] homebrew spell library unavailable",error))
     let firstToken:string|null = result.token
     const ws = new SessionTransport({
       baseUrl:result.baseUrl, sessionId:id, userId:"", role:result.role === "MASTER" ? "MASTER" : "PLAYER",
       clientId:result.clientId, useTokenAuth:true, tokenEndpoint:"", healthTimeoutMs:15000,
       onKicked:()=>{setError("Acesso à sessão revogado.");disconnect()},
       onStatusChange:state=>{
         if(socket.current !== ws)return
         if(state === "reconnecting" || state === "error" || state === "disconnected")setPendingCreatureAdd(null)
         setStatus(state === "connected" ? "Conectado à sessão"
           : state === "reconnecting" ? "Reconectando à sessão..."
           : state === "error" ? "Erro de conexão; tentando novamente..."
           : state === "connecting" ? "Aguardando sincronização..."
           : "Desconectado")
       },
       getConnectionToken:async()=>{
         if(firstToken){const value=firstToken;firstToken=null;return value}
         const renewed=await api<{token:string}>("?op=connect&sessionId="+encodeURIComponent(id)+"&clientId="+encodeURIComponent(result.clientId))
         return renewed.token
       },
       onMessage:rawMessage=>{
         if(socket.current !== ws)return
         const event = {data:rawMessage}

       if (socket.current !== ws) return
       let message: Record<string, unknown>
       try { message = JSON.parse(event.data) as Record<string, unknown> } catch { return }
       const entries = Array.isArray(message.characters) ? message.characters : []
       const character = asRecord(message.character)
       if (message.type === "session.dice.result") {
         const result = message.result as Extract<DiceHistoryEntry,{kind:"dice"}>["result"]
         if (result && typeof result.id === "string") recordDiceResult({kind:"dice",result})
         if(shouldOpenDicePopover(activeAreaRef.current, dedicatedDiceRequests.current.has(String(asRecord(message.result).requestId)), isDicePopover))void openDicePopover()
         publishServerDiceRoll(message.result as Parameters<typeof publishServerDiceRoll>[0])
       }
       if (message.type === "session.creature.result") {
         if(shouldOpenDicePopover(activeAreaRef.current, dedicatedDiceRequests.current.has(String(asRecord(message.result).requestId)), isDicePopover))void openDicePopover()
       }
       if (message.type === "session.action.result") {
         const result = message.result as Extract<DiceHistoryEntry,{kind:"action"}>["result"]
         if (result && typeof result.id === "string") recordDiceResult({kind:"action",result})
         if(shouldOpenDicePopover(activeAreaRef.current, dedicatedDiceRequests.current.has(String(asRecord(message.result).requestId)), isDicePopover))void openDicePopover()
         publishServerActionRoll(message.result as Parameters<typeof publishServerActionRoll>[0])
       }
       if (message.type === "session.error") {
         const messageText = String(message.message ?? "Erro na sessão.")
         setError(messageText)
         for(const notify of initiativeWaiters.current)notify(null,new Error(messageText))
         if (String(message.code ?? "").startsWith("INITIATIVE_")) setPendingCreatureAdd(null)

         if (String(message.code ?? "").startsWith("CREATURE_")) setCreatureRollError(messageText)
       }
       if (message.type === "session.ready") {
         setError("")
         setStatus("Conectado à sessão")
         // SessionTransport owns authenticated heartbeats and reconnection.
       }
       if (message.type === "session.characters.snapshot") setCharacters(Object.fromEntries(entries.map((v: unknown) => { const c = v as RuntimeCharacter; return [c.characterId, c] })))
       if (message.type === "session.character.updated") setCharacters(previous => ({ ...previous, [String(character.characterId)]: character as RuntimeCharacter }))
       if (message.type === "session.character.removed") setCharacters(previous => { const copy = { ...previous }; delete copy[String(message.characterId)]; return copy })
       if (message.type === "session.abilities.snapshot") setAbilities(Object.fromEntries(entries.map((v: unknown) => { const c = v as AbilityState; return [c.characterId, c] })))
       if (message.type === "session.abilities.updated") setAbilities(previous => ({ ...previous, [String(character.characterId)]: character as AbilityState }))
       if (message.type === "session.initiative.snapshot" || message.type === "session.initiative.updated") {
         const state=asRecord(message.state)
         initiativeSnapshotRef.current=state
         setInitiativeState(state)
         for(const notify of initiativeWaiters.current)notify(state)
       }
       if (message.type === "session.companions.snapshot") setCompanionsById(Object.fromEntries((message.companions as {creatureId:string}[]).map(entry => [entry.creatureId, entry])) as SessionRuntimeContextValue["companionsById"])
       if (message.type === "session.companions.updated") setCompanionsById(previous => ({...previous, [String(asRecord(message.companion).creatureId)]: message.companion}) as SessionRuntimeContextValue["companionsById"])
       if (message.type === "session.inventory.snapshot" || message.type === "session.inventory.updated") setInventoryState(asRecord(message.state))
       if (message.type === "session.config.snapshot") setRuntimeConfig(asRecord(message.snapshot))
       if (message.type === "session.conditions.snapshot") setConditions(Object.fromEntries(entries.map((v: unknown) => { const c = v as {characterId: string}; return [c.characterId, asRecord(c)] })))
       if (message.type === "session.conditions.updated") setConditions(previous => ({...previous,[String(character.characterId)]:character}))
       if (message.type === "session.hp.snapshot") setHp(Object.fromEntries(entries.map((v: unknown) => { const c = v as RuntimeHp; return [c.characterId, c] })))
       if (message.type === "session.hp.updated") setHp(previous => ({ ...previous, [String(character.characterId)]: character as RuntimeHp }))
       }
     })
     socket.current=ws
     ws.connect()
   } catch (e) { if(generation!==connectionGeneration.current)return; setStatus("Desconectado"); setError(String(e instanceof Error ? e.message : e)); throw e }
 }, [api, disconnect, openDicePopover])
 accountGrantRequest.current=token=>{void acceptAccount(token).then(()=>{if(connected&&sessionId)return connectSession(sessionId)}).catch(error=>setError(String(error instanceof Error?error.message:error)))}
 useEffect(() => {
   if (isDicePopover || isAssociatePopover || isInitiativePopover) return
   if (!connected || !roomBinding || !roomId) { disconnect(); setSessionId(""); return }
   let active=true, timer:ReturnType<typeof setTimeout>|undefined, attempt=0
   const join = async () => {
     try {
       const resolved=await api<{sessionId:string}>("?op=resolve-room&roomId="+encodeURIComponent(roomId)+"&binding="+encodeURIComponent(JSON.stringify(roomBinding)))
       if(active) await connectSession(resolved.sessionId)
     } catch(error) {
       if(!active)return
       const status=(error as {status?:number}).status
       if(status===400||status===401||status===403){setError(String(error instanceof Error?error.message:error));return}
       timer=setTimeout(()=>void join(),Math.min(1000*2**attempt++,10000))
     }
   }
   void join()
   return()=>{active=false;if(timer)clearTimeout(timer);disconnect()}
 }, [connected, roomBinding?.signature, roomId, api, connectSession, disconnect])
 const bindRoom = async (remove=false) => {
   if(owlbearRole!=="GM" || bindingBusy)return
   if(remove && role!=="MASTER")return
   setBindingBusy(true);setError("")
   try{
     if(remove) await OBR.room.setMetadata({[ROOM_SESSION_METADATA]:null})
     else {
       if(!sessions.some(session=>session.id===bindingChoice && session.role==="MASTER"))throw Error("Selecione uma sessão em que você é mestre.")
       const result=await api<{binding:RoomSessionBinding}>("?op=bind-room&roomId="+encodeURIComponent(roomId)+"&sessionId="+encodeURIComponent(bindingChoice))
       await OBR.room.setMetadata({[ROOM_SESSION_METADATA]:result.binding})
     }
   }catch(error){setError(String(error instanceof Error?error.message:error))}
   finally{setBindingBusy(false)}
 }
 useEffect(()=>{
   if(!accountUserId||!sessionId||!Object.keys(characters).length)return
   const key=characterStorageKey(origin,accountUserId,sessionId)
   if(restoredSelectionKey.current===key)return
   restoredSelectionKey.current=key
   let remembered:string|null=null
   try{remembered=localStorage.getItem(key)}catch{}
   if(remembered && characters[remembered]?.active!==false && (characters[remembered]?.character||abilities[remembered]))setSelectedId(remembered)
   else {
     const own=Object.values(characters).filter(character=>character.active!==false&&character.ownerUserId===accountUserId)
     if(own.length===1)setSelectedId(own[0].characterId)
   }
 },[accountUserId,sessionId,characters,abilities])
 useEffect(()=>{
   if(!accountUserId||!sessionId||!selectedId||(!characters[selectedId]?.character&&!abilities[selectedId]))return
   try{localStorage.setItem(characterStorageKey(origin,accountUserId,sessionId),selectedId)}catch{}
 },[accountUserId,sessionId,selectedId,characters,abilities])
 const initiativeSession = initiativeState?.initialized === true
   ? normalizeInitiativeSession(asRecord(initiativeState.session) as Partial<InitiativeSession>)
   : null
 const initiativeEntries = initiativeSession?.entries ?? []
 useActiveInitiativeTokenMarker({
   ready: ready && !isDicePopover && !isAssociatePopover && !isInitiativePopover,
   connected: status==="Conectado à sessão",
   sessionId,role,session:initiativeSession,
 })
 const resolveEntryInitiativeBonus = (entry: InitiativeEntry): number => {
   if (entry.sourceId?.startsWith("compendium:")) {
     const creature = findOwlbearInitiativeCreature(availableCreatures, entry)
     if (creature) return getCreatureEffectiveInitiative(creature, entry.conditions, entry)
   }
   if (entry.sourceId) {
     const characterRaw = abilities[entry.sourceId]?.character ?? characters[entry.sourceId]?.character
     if (characterRaw) {
       try {
         return hydrateOwlbearCharacter(
           asRecord(characterRaw),
           asRecord(hp[entry.sourceId]),
           asRecord(conditions[entry.sourceId]),
         ).getEffectiveInitiative()
       } catch (error) {
         console.warn("[owlbear] initiative bonus fallback", error)
       }
     }
   }
   return entry.initiativeBonus
 }
 initiativeBridge.current={
   session:initiativeSession,role,connected:status==="Conectado à sessão",
   rollingEnabled:asRecord(runtimeConfig?.config).diceRollingEnabled!==false,
   resolveBonus:resolveEntryInitiativeBonus,
   tokenImport:tokenImportState,
   bringTokens:(hidden,entryId)=>{void bringInitiativeTokens(hidden,entryId)},
 }
 useEffect(()=>{
   if(isInitiativePopover||isDicePopover||isAssociatePopover)return
   const {session,role,connected,rollingEnabled,tokenImport}=initiativeBridge.current
   initiativeChannel.current?.postMessage({type:"state",value:{session,role,connected,rollingEnabled,tokenImport,layout:initiativeLayout.current??undefined}})
 },[initiativeState,role,status,runtimeConfig,abilities,hp,conditions,tokenImportState])
 const catalogCreature=role==="MASTER"&&selectedToken?.catalogSessionId===sessionId&&selectedToken?.catalogId
  ? availableCreatures.find(c=>c.id===selectedToken.catalogId):undefined
 const linkedCreature=role==="MASTER"&&selectedToken?.creatureLink?.sessionId===sessionId
  ? initiativeEntries.find(entry=>entry.id===selectedToken.creatureLink?.entryId):undefined
 // A unique boss has multiple turns but a single combatantId. Resolve the
 // catalog token to that combatant automatically instead of showing spell previews.
 const catalogEntries=catalogCreature
  ? initiativeEntries.filter(entry=>entry.sourceId==="compendium:"+catalogCreature.id)
  : []
 const matchingCombatants=new Set(catalogEntries.map(entry=>entry.combatantId||entry.id))
 const inferredCreature=!linkedCreature&&catalogCreature?.unique&&matchingCombatants.size===1
  ? catalogEntries[0]:undefined
 const boundCreature=linkedCreature??inferredCreature
 useEffect(()=>{
   if(!inferredCreature||!selectedToken?.id||!sessionId||status!=="Conectado à sessão"||role!=="MASTER")return
   // Persist an unambiguous identity so active-turn token markers and resource
   // consumption use the exact combatant, including bosses with several turns.
   void setTokenCreatureLink(selectedToken.id,{sessionId,entryId:inferredCreature.id})
     .catch(error=>setTokenLinkError("Não foi possível associar criatura da iniciativa: "+String(error)))
 },[inferredCreature?.id,selectedToken?.id,sessionId,status,role])
 const waitForInitiative = (predicate:(state:Record<string,unknown>)=>boolean, send:()=>boolean) =>
   new Promise<Record<string,unknown>>((resolve,reject)=>{
     const timeout=setTimeout(()=>{initiativeWaiters.current.delete(notify);reject(Error("A iniciativa não confirmou a alteração. Confira a conexão antes de tentar novamente."))},15000)
     const notify=(state:Record<string,unknown>|null,error?:Error)=>{
       if(!error && (!state||!predicate(state)))return
       clearTimeout(timeout);initiativeWaiters.current.delete(notify)
       if(error)reject(error);else resolve(state!)
     }
     initiativeWaiters.current.add(notify)
     try{if(!send())notify(null,Error("Sessão desconectada."))}
     catch(error){notify(null,error instanceof Error?error:Error(String(error)))}
   })
 useEffect(() => {
   if (!ready || isDicePopover || isAssociatePopover || isInitiativePopover) return
   return OBR.scene.onReadyChange(() => { sceneGeneration.current += 1 })
 }, [ready])

 const loadPreparedEncounters = useCallback(async () => {
   if (!roomBinding || !roomId || roomBinding.sessionId !== sessionId) return []
   const response = await api<{ runs: PreparedOwlbearRun[] }>(
     "?op=prepared-encounters&roomId=" + encodeURIComponent(roomId)
       + "&binding=" + encodeURIComponent(JSON.stringify(roomBinding)),
   )
   return response.runs
 }, [api, roomBinding, roomId, sessionId])

 const preparedEncounterSocket = socket.current
 const launchEncounterPhase = (run: PreparedOwlbearRun, prepared: PreparedOwlbearRun["encounters"][number], phase: EncounterPhase) => {
   const generation = connectionGeneration.current
   const scene = sceneGeneration.current
   const digitalDiceEnabled = asRecord(runtimeConfig?.config).diceRollingEnabled !== false
   return launchPreparedPhase(run, prepared, phase, availableCreatures, {
     obr: OBR, buildImage, sessionId, digitalDiceEnabled,
     isMaster: role === "MASTER" && status === "Conectado à sessão" && roomBinding?.sessionId === sessionId,
     isCurrent: () => preparedEncounterSocket === socket.current && generation === connectionGeneration.current && scene === sceneGeneration.current,
     placeholderUrl: new URL("/icon.png", window.location.origin).href,
     playerEntries: () => Object.values(characters).flatMap(character => {
       if (character.active === false) return []
       const raw = abilities[character.characterId]?.character ?? character.character
       if (!raw) return []
       const model = hydrateOwlbearCharacter(asRecord(raw), asRecord(hp[character.characterId]), asRecord(conditions[character.characterId]))
       return model.get("sheet").type === "pc" ? [playerInitiativeEntry(model, digitalDiceEnabled)] : []
     }),
     getSnapshot: () => initiativeSnapshotRef.current,
     send: message => socket.current?.sendRaw(JSON.stringify(message)) ?? false,
     wait: waitForInitiative,
   })
 }

 async function bringInitiativeTokens(hidden:boolean,entryId?:string) {
   if(tokenImportBusy.current)return
   tokenImportBusy.current=true
   setTokenImportState({busy:true,message:"",error:""})
   const generation=connectionGeneration.current
   const scene=sceneGeneration.current
   const transport=socket.current
   const isCurrent=()=>generation===connectionGeneration.current&&scene===sceneGeneration.current&&transport===socket.current
   try {
     const result=await importInitiativeTokens({hidden,entryId},{
       obr:OBR,buildImage,sessionId,
       isMaster:role==="MASTER"&&status==="Conectado à sessão"&&roomBinding?.sessionId===sessionId,
       isCurrent,
       getSession:()=>initiativeSnapshotRef.current?.initialized===true
         ? normalizeInitiativeSession(asRecord(initiativeSnapshotRef.current.session) as Partial<InitiativeSession>):null,
       creatures:availableCreatures,
       placeholderUrl:new URL("/icon.png",window.location.origin).href,
     })
     setTokenImportState({busy:false,error:"",message:
       (result.created ? `${result.created} token(s) criado(s). Arraste para posicionar.` : "Todos os participantes já têm tokens nesta cena.")
       +(result.placeholders ? ` ${result.placeholders} com imagem padrão.` : ""),
     })
   }catch(error){setTokenImportState({busy:false,message:"",error:String(error instanceof Error?error.message:error)})}
   finally{tokenImportBusy.current=false}
 }

 const spawnCreatureTokens = async (creature:CompendiumCreature, quantity:number, addInitiative:boolean, hidden:boolean, wearRequest?:WearRequest) => {
   const generation=connectionGeneration.current
   await spawnCompendiumTokens(creature,quantity,addInitiative,hidden,{
     obr:OBR,buildImage,sessionId,
     isMaster:role==="MASTER"&&status==="Conectado à sessão",
     isCurrent:()=>generation===connectionGeneration.current,
     digitalDiceEnabled:asRecord(runtimeConfig?.config).diceRollingEnabled!==false,
     wearRequest,
     getSnapshot:()=>initiativeSnapshotRef.current,
     send:message=>socket.current?.sendRaw(JSON.stringify(message))??false,
     wait:waitForInitiative,
   })
 }
 const addCatalogToInitiative=(hidden=false)=>{
   if(!catalogCreature||status!=="Conectado à sessão"||role!=="MASTER"||!selectedToken||pendingCreatureAdd)return
   if (!initiativeSession) { setError("Crie a iniciativa antes de adicionar criaturas."); return }
   const instanceId = selectedToken.wearInstanceId ?? selectedToken.id
   const entries = createCreatureInitiativeEntries(catalogCreature, initiativeEntries, {
     hidden,
     deferHpRoll: true,
     digitalDiceEnabled: asRecord(runtimeConfig?.config).diceRollingEnabled !== false,
   }).map(entry => ({ ...entry, wearInstanceId: typeof instanceId === "string" ? instanceId : undefined }))
   const entryId = entries[0]?.id
   if (!entryId) { setError("Esta criatura única já está na iniciativa."); return }
   if(socket.current?.sendRaw(JSON.stringify({type:"session.initiative.operation",operation:{type:"initiative.entries.add",characterId:"session",entries}})))setPendingCreatureAdd({tokenId:selectedToken.id,entryId,sessionId,revision:Number(initiativeState?.revision??0)})
   else setError("Não foi possível enviar a criatura à iniciativa.")
 }
 useEffect(()=>{
   if(!pendingCreatureAdd)return
   if(pendingCreatureAdd.sessionId!==sessionId||status!=="Conectado à sessão"||initiativeState?.initialized!==true){
     setPendingCreatureAdd(null)
     return
   }
   const timeout=window.setTimeout(()=>{
     setPendingCreatureAdd(null)
     setError("A confirmação da criatura demorou demais. Verifique a iniciativa antes de tentar novamente.")
   },15000)
   return()=>window.clearTimeout(timeout)
 },[pendingCreatureAdd,sessionId,status,initiativeState?.initialized])
 useEffect(()=>{
   if(!pendingCreatureAdd||pendingCreatureAdd.sessionId!==sessionId)return
   const entries=Array.isArray(asRecord(initiativeState?.session).entries)?asRecord(initiativeState?.session).entries as Record<string,unknown>[]:[]
   if(!entries.some(entry=>entry.id===pendingCreatureAdd.entryId)){
     if(Number(initiativeState?.revision)>pendingCreatureAdd.revision&&entries.length===0)setPendingCreatureAdd(null)
     return
   }
   void setTokenCreatureLink(pendingCreatureAdd.tokenId,{sessionId,entryId:pendingCreatureAdd.entryId})
     .then(()=>setPendingCreatureAdd(null))
     .catch(error=>{setError("Criatura adicionada, mas token não foi vinculado: "+String(error));setPendingCreatureAdd(null)})
 },[pendingCreatureAdd,sessionId,initiativeState])
 const list = Object.values(characters).filter(c => c.active !== false && (c.character || abilities[c.characterId]))
 const chosen = characters[selectedId]
 const raw = asRecord(abilities[selectedId]?.character ?? chosen?.character)
 const sheet = asRecord(raw.sheet)
 const health = hp[selectedId]
 const attributes = asRecord(sheet.attributes)
 if(!isInitiativePopover&&!isAssociatePopover&&!isDicePopover&&!connected)return <OwlbearDisconnectedScreen origin={origin} onConnect={connectAccount} busy={loginPending||restoringAccount} error={error}/>
 if(isInitiativePopover&&!sharedInitiative.connected)return <OwlbearDisconnectedScreen origin={origin} onConnect={connectAccount} busy={loginPending} error={error}/>
 if(isAssociatePopover&&!associationState.connected)return <OwlbearDisconnectedScreen origin={origin} onConnect={connectAccount} busy={loginPending} error={error}/>
 if(isDicePopover&&!sharedDice.connected)return <OwlbearDisconnectedScreen origin={origin} onConnect={connectAccount} busy={loginPending} error={error}/>
 if(isInitiativePopover)return <main className="owlbear-shell owlbear-initiative-overlay owlbear-initiative-compact">
   <OwlbearInitiativeStrip
     session={sharedInitiative.session}
     isMaster={sharedInitiative.role==="MASTER"}
     connected={sharedInitiative.connected}
     rollingEnabled={sharedInitiative.rollingEnabled}
     resolveBonus={entry=>entry.initiativeBonus}
     onInitialize={()=>{initiativeChannel.current?.postMessage({type:"initialize"});return initiativeChannel.current!==null}}
     onOperation={operation=>{initiativeChannel.current?.postMessage({type:"operation",operation});return initiativeChannel.current!==null}}
     onRoll={entry=>{initiativeChannel.current?.postMessage({type:"roll",entryId:entry.id});return initiativeChannel.current!==null}}
     tokenImportState={sharedInitiative.tokenImport}
     onBringTokens={(hidden,entryId)=>{initiativeChannel.current?.postMessage({type:"bring-tokens",hidden,entryId})}}
     onClose={()=>void OBR.popover.close(INITIATIVE_POPOVER_ID)}
     minimized={sharedInitiative.layout?.minimized}
     heading={<InitiativeWindowHandle onChange={(dx,dy)=>initiativeChannel.current?.postMessage({type:"window-change",change:{type:"move",dx,dy}})}/>}
     resizeHandle={<InitiativeWindowHandle resize onChange={(dx,dy)=>initiativeChannel.current?.postMessage({type:"window-change",change:{type:"resize",dx,dy}})}/>}
     windowControls={<>
       <button type="button" title="Restaurar posição e tamanho" aria-label="Restaurar posição da iniciativa" onClick={()=>initiativeChannel.current?.postMessage({type:"window-change",change:{type:"reset"}})}>↺</button>
       <button type="button" title={sharedInitiative.layout?.minimized?"Expandir iniciativa":"Minimizar iniciativa"} aria-label={sharedInitiative.layout?.minimized?"Expandir iniciativa":"Minimizar iniciativa"} onClick={()=>initiativeChannel.current?.postMessage({type:"window-change",change:{type:"minimize"}})}>{sharedInitiative.layout?.minimized?"▣":"−"}</button>
     </>}
   />
 </main>
 if(isAssociatePopover)return <main className="owlbear-shell">
   <section className="grid gap-3 p-4">
     <div className="flex items-center justify-between gap-2">
       <h2 className="text-sm font-semibold text-textH">Associar ficha ao token</h2>
       <button type="button" onClick={()=>void OBR.popover.close(ASSOC_POPOVER_ID)} className="rounded border border-border px-2 py-1 text-xs">Fechar</button>
     </div>
     {!associationState.connected?<p className="text-xs text-textMuted">Abra e conecte o painel principal do D&D Manager à sessão para associar um personagem.</p>:<>
       {associationState.role==="MASTER"&&<div className="flex gap-2"><button type="button" onClick={()=>{setAssociationKind("character");setAssociationChoice("");setAssociationSearch("")}} className={"rounded px-3 py-2 text-xs "+(associationKind==="character"?"bg-accentBg":"border border-border")}>Personagem</button><button type="button" onClick={()=>{setAssociationKind("creature");setAssociationChoice("");setAssociationSearch("")}} className={"rounded px-3 py-2 text-xs "+(associationKind==="creature"?"bg-accentBg":"border border-border")}>Criatura na iniciativa</button><button type="button" onClick={()=>{setAssociationKind("catalog");setAssociationChoice("");setAssociationSearch("")}} className={"rounded px-3 py-2 text-xs "+(associationKind==="catalog"?"bg-accentBg":"border border-border")}>Compêndio</button></div>}
       <label className="grid gap-1 text-xs text-textH">
         {associationKind==="catalog"?"Pesquisar criatura do compêndio":associationKind==="creature"?"Pesquisar criatura na iniciativa":"Pesquisar personagem"}
         <input type="search" className="w-full rounded-lg border border-border bg-bg-subtle px-3 py-2 text-sm"
           placeholder={associationKind==="catalog"?"Ex.: Medusa, dragão, goblin...":"Digite parte do nome..."}
           value={associationSearch} onChange={event=>{setAssociationSearch(event.target.value);setAssociationChoice("")}}/>
       </label>
       <label className="grid gap-2 text-xs text-textH">{associationKind==="creature"?"Instância da criatura":associationKind==="catalog"?"Criatura do compêndio":"Personagem da sessão"}
         <select className="w-full rounded-lg border border-border bg-bg-subtle px-3 py-2" value={associationChoice}
           onChange={event=>setAssociationChoice(event.target.value)}>
           <option value="">{associationResults.total ? "Selecione uma opção..." : "Nenhum resultado"}</option>
           {associationResults.matches.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
         </select>
         <span className="text-[11px] text-textMuted">
           {associationResults.total} resultado(s){associationResults.total > associationResults.matches.length ? ` · mostrando os primeiros ${associationResults.matches.length}; refine a busca` : ""}
         </span>
       </label>
       {associationKind==="catalog" && !associationState.catalog?.length && <p className="text-xs text-textMuted">Nenhuma criatura recebida do compêndio da campanha. Verifique se o compêndio foi salvo em Criação.</p>}
       <button type="button" disabled={!associationChoice||associationBusy} onClick={()=>void submitAssociation(false)}
         className="rounded-lg bg-accentBg px-3 py-2 text-xs font-semibold text-textH disabled:opacity-40">Associar {associationKind==="character"?"personagem":"criatura"}</button>
       <button type="button" disabled={associationBusy} onClick={()=>void submitAssociation(true)}
         className="rounded-lg border border-border px-3 py-2 text-xs text-textH">Desassociar token</button>
     </>}
     {associationError&&<p role="alert" className="text-xs text-danger">{associationError}</p>}
   </section>
 </main>
 if(isDicePopover)return <main className="owlbear-shell">
   <div className="flex items-center justify-between border-b border-border bg-bg px-3 py-2">
     <strong className="text-sm text-textH">Rolador de dados</strong>
     <button type="button" onClick={()=>void OBR.popover.close(DICE_POPOVER_ID)} aria-label="Fechar rolador"
       className="rounded-lg border border-border px-3 py-1 text-sm text-textH">Fechar ✕</button>
   </div>
   <SessionDicePanel connected={sharedDice.connected} selectedCharacterId={sharedDice.selectedCharacterId}
     history={sharedDice.history} canAdjust={sharedDice.canAdjust} onAdjust={request=>diceChannel.current?.postMessage({type:"adjust-roll",request})} characterNames={sharedDice.characterNames} onRoll={request=>{
       if(!sharedDice.connected)return false
       diceChannel.current?.postMessage({type:"roll",request})
       return diceChannel.current!==null
     }}/>
 </main>
 return <main className="owlbear-shell">
 <header><strong>{isDicePopover ? "D&D Manager · Dados" : "D&D Manager"}</strong><span>{ready ? "Owlbear conectado" : "Pré-visualização"}</span></header>
 <section>
 {error && <div role="alert" className="error flex items-start justify-between gap-3">
   <span className="min-w-0 break-words">{error}</span>
   <button type="button" aria-label="Fechar aviso de erro" onClick={()=>setError("")} className="shrink-0 rounded border border-current px-2 py-1 text-xs hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2">Fechar ✕</button>
 </div>}
 {!connected ? <button type="button" onClick={connectAccount}>Conectar minha conta</button> : <details className="mb-3 rounded-xl border border-border p-3" onToggle={event=>{if(event.currentTarget.open&&owlbearRole==="GM")void refreshSessions()}}>
   <summary className="cursor-pointer text-sm text-textH">Configurações {roomBinding ? "· "+roomBinding.sessionName : "da sala"}</summary>
   <div className="mt-3 grid gap-3">
     <button type="button" onClick={changeAccount}>Trocar conta</button>
     {owlbearRole==="GM" ? <>
       <label className="field">Sessão vinculada à sala
         <select value={bindingChoice} onChange={event=>setBindingChoice(event.target.value)}>
           <option value="">Escolha uma sessão em que você é mestre</option>
           {sessions.filter(session=>session.role==="MASTER").map(session=><option key={session.id} value={session.id}>{session.name}</option>)}
         </select>
       </label>
       <button type="button" disabled={!bindingChoice||bindingBusy} onClick={()=>void bindRoom()}>Vincular sessão à sala</button>
       {roomBinding && role==="MASTER" ? <button type="button" disabled={bindingBusy} onClick={()=>void bindRoom(true)}>Desvincular sala</button>:null}
     </>:null}
   </div>
 </details>}
 {!roomBinding ? <p className="text-sm text-textMuted">Aguardando o mestre vincular uma sessão à sala.</p> : <p className="text-xs text-textMuted">{roomBinding.sessionName} · {status}</p>}
 <label className="field">Personagem da sessão<select value={selectedId} onChange={e => setSelectedId(e.target.value)}><option value="">Selecione um personagem...</option>{list.map(c => <option key={c.characterId} value={c.characterId}>{String(asRecord(abilities[c.characterId]?.character ?? c.character).name ?? c.characterId)}</option>)}</select></label>
 {!isDicePopover && selectedToken && <div className="mb-3 grid gap-2 rounded-xl border border-border bg-bg p-3 text-xs">
   <strong className="text-textH">Token selecionado: {selectedToken.name || "Sem nome"}</strong>
   <span className="text-textMuted">{selectedToken.link?.sessionId===sessionId
     ? "Associado a: " + String(asRecord(abilities[selectedToken.link.characterId]?.character ?? characters[selectedToken.link.characterId]?.character).name ?? selectedToken.link.characterId)
     : selectedToken.link ? "Associado a outra sessão" : "Nenhuma ficha associada"}</span>
   <div className="flex flex-wrap gap-2">
     <button type="button" disabled={!selectedId || status!=="Conectado à sessão"} onClick={()=>void saveTokenLink()}
       className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 font-semibold text-textH disabled:opacity-40">{selectedToken.link?"Trocar associação":"Associar ficha selecionada"}</button>
     {selectedToken.link && <button type="button" onClick={()=>void saveTokenLink(true)}
       className="rounded-lg border border-border px-3 py-2 text-textH">Desassociar</button>}
   </div>
   {tokenLinkError && <p role="alert" className="text-danger">{tokenLinkError}</p>}
 </div>}
 <div className="mb-3 flex flex-wrap gap-2">
 <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-xs font-semibold text-textH" onClick={()=>void openInitiativePopover()}>Abrir iniciativa no mapa ↗</button>
 <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-xs font-semibold text-textH" onClick={()=>void openDicePopover()}>Abrir rolador separado ↗</button>
 </div>
 {!isDicePopover && <div className="mb-3 flex flex-wrap gap-2 rounded-xl border border-border bg-bg p-1" role="tablist" aria-label="Ferramentas da sessão">
 <button type="button" role="tab" aria-selected={activeArea==="sheet"} onClick={()=>setActiveArea("sheet")} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${activeArea==="sheet"?"bg-accentBg text-textH":"text-textMuted hover:bg-bg-subtle"}`}>Ficha</button>
 {([['party','Inventário do grupo'],['ground','Chão'],['companions','Acompanhantes']] as const).map(([area,label]) => <button key={area} type="button" role="tab" aria-selected={activeArea===area} onClick={()=>setActiveArea(area)} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${activeArea===area?'bg-accentBg text-textH':'text-textMuted hover:bg-bg-subtle'}`}>{label}</button>)}
 <button type="button" role="tab" aria-selected={activeArea==="dice"} onClick={()=>setActiveArea("dice")} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${activeArea==="dice"?"bg-accentBg text-textH":"text-textMuted hover:bg-bg-subtle"}`}>Dados</button>
 {role==="MASTER" && owlbearRole==="GM" ? <button type="button" role="tab" aria-selected={activeArea==="compendium"} onClick={()=>setActiveArea("compendium")} className={`flex-1 rounded-lg px-3 py-2 text-sm ${activeArea==="compendium"?"bg-accentBg text-textH":"text-textMuted"}`}>Compêndio</button>:null}
 </div>}
 {(activeArea === "party" || activeArea === "ground" || activeArea === "companions") && sessionId ? <div role="tabpanel">
   {status !== "Conectado à sessão" ? <p role="status" className="text-textMuted">Reconectando à sessão…</p> : (activeArea !== "companions" && !inventoryState?.initialized) || !runtimeConfig ? <p role="status" className="text-textMuted">Carregando dados da sessão…</p> : <NativeSessionToolsHost key={sessionId} area={activeArea} userId={accountUserId} spells={sessionSpells} runtime={{
     status: "connected", sessionId, role: role === "MASTER" ? "MASTER" : "PLAYER",
     runtimeConfigSnapshot: runtimeConfig, inventoryState, initiativeState, companionsById,
     sessionCharactersById: characters, abilitiesByCharacterId: abilities, hpByCharacterId: hp, conditionsByCharacterId: conditions,
     characterSnapshotReady: true,
     initializeHp: () => false, initializeConditions: () => false, initializeInventory: () => false, initializeInitiative: () => false,
     dispatchInventoryOperation: (operation: unknown) => socket.current?.sendRaw(JSON.stringify({type:"session.inventory.operation",operation})) ?? false,
     dispatchCompanionOperation: (operation: unknown) => socket.current?.sendRaw(JSON.stringify({type:"session.companions.operation",operation})) ?? false,
     dispatchInitiativeOperation: (operation: unknown) => socket.current?.sendRaw(JSON.stringify({type:"session.initiative.operation",operation})) ?? false,
   } as unknown as SessionRuntimeContextValue} />}
 </div>:null}
 <div role="tabpanel" hidden={activeArea!=="dice"}><SessionDicePanel connected={status==="Conectado à sessão"} selectedCharacterId={selectedId || undefined} history={rollHistory} canAdjust={role==="MASTER"} onAdjust={request=>{
   const old=currentDiceState.current.history.find(entry=>entry.result.id===request.rollId)
   if(old)dedicatedDiceRequests.current.add(old.result.requestId)
   socket.current?.sendRaw(JSON.stringify({type:"session.roll.adjust",request}))
 }} characterNames={characterNames} onRoll={request=>{
   if(dedicatedDiceRequests.current.size>200)dedicatedDiceRequests.current.clear()
   dedicatedDiceRequests.current.add(String(request.requestId))
   return socket.current?.sendRaw(JSON.stringify({type:"session.dice.roll",request}))??false
 }}/></div>
 {role==="MASTER" && owlbearRole==="GM" ? <div role="tabpanel" hidden={activeArea!=="compendium"}>{activeArea==="compendium" && status==="Conectado à sessão" && roomBinding?.sessionId===sessionId
   ? <PreparedEncountersPanel key={roomBinding.signature} load={loadPreparedEncounters} launch={launchEncounterPhase}/>
   : null}<CreatureSpawner rollingEnabled={asRecord(runtimeConfig?.config).diceRollingEnabled !== false} wearRules={normalizeCreatureWear(asRecord(runtimeConfig?.config).creatureWear)} creatures={availableCreatures} connected={status==="Conectado à sessão"} onSpawn={spawnCreatureTokens}/></div>:null}
 {!isDicePopover && <div role="tabpanel" hidden={activeArea!=="sheet"}>
 {activeArea !== "sheet" ? null : catalogCreature && !boundCreature ? <MagicProvider spells={sessionSpells}><div className="grid gap-3"><CreatureQuickSheet data={quickSheetFromCompendiumCreature(catalogCreature,undefined,{enableRolls:false,serverSpellIndexes})} compact/>{catalogEntries.length>0 && catalogCreature.unique ? <p className="text-xs text-textMuted">Associe o token à criatura única já existente para conjurar e consumir recursos.</p> : <p className="text-xs text-textMuted">Adicione esta criatura à iniciativa para habilitar conjuração e controle de recursos.</p>}{catalogEntries.length>0 && catalogCreature.unique
  ? <button type="button" onClick={()=>{if(selectedToken)void OBR.popover.open({id:ASSOC_POPOVER_ID,url:"/?panel=associate&tokenId="+encodeURIComponent(selectedToken.id),width:420,height:520,anchorReference:"POSITION",anchorPosition:{left:window.screen.availWidth/2,top:140},anchorOrigin:{horizontal:"CENTER",vertical:"TOP"},transformOrigin:{horizontal:"CENTER",vertical:"TOP"}}).catch(error=>setTokenLinkError(String(error)))}} className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-sm font-semibold">Associar token à criatura</button>
  : <CreatureInitiativeAddButtons disabled={!initiativeSession||status!=="Conectado à sessão"} pending={Boolean(pendingCreatureAdd)} onAdd={addCatalogToInitiative}/>}</div></MagicProvider> : boundCreature ? <CreatureTokenInspector key={boundCreature.id} entry={boundCreature} creature={findOwlbearInitiativeCreature(availableCreatures,boundCreature)} spells={sessionSpells} serverSpellIndexes={serverSpellIndexes} creatureRollError={creatureRollError} connected={status==="Conectado à sessão"} onOperation={operation=>socket.current?.sendRaw(JSON.stringify({type:"session.initiative.operation",operation}))??false}/> : selectedId && chosen && <article className="character-panel">
 <CharacterSheetHeader experience={normalizeCampaignProgressionSettings(asRecord(runtimeConfig?.config).progression).mode === "xp" ? getExperienceProgress(hydrateOwlbearCharacter(raw, asRecord(health), asRecord(conditions[selectedId]))) : undefined} portrait={typeof asRecord(raw.profile).imageUrl === "string" ? String(asRecord(raw.profile).imageUrl) : undefined} name={String(raw.name ?? "Personagem")} summary={formatCharacterClassSummary(hydrateOwlbearCharacter(raw, asRecord(health), asRecord(conditions[selectedId])).get("sheet").classes)} />
 <NativeCharacterSheetHost
   characterId={selectedId} raw={raw} hp={health as unknown as Record<string, unknown>} conditions={conditions[selectedId]} runtimeConfig={runtimeConfig} inventoryState={inventoryState} spells={sessionSpells as unknown as Record<string, unknown>[]} loadOfficialSpells={loadOfficialSpells} role={role === "MASTER" ? "MASTER" : "PLAYER"}
   sessionId={sessionId} connected={status === "Conectado à sessão"}
   send={message => socket.current?.sendRaw(JSON.stringify(message)) ?? false}
 />
 </article>}
 </div>}
 </section>
 </main>
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>)
