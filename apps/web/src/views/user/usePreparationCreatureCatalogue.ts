import {useEffect,useState} from "react"
import {getCreationSnapshot} from "../../api/creation"
import type {CompendiumCreature} from "../../models/creatures/CompendiumCreature"

export function usePreparationCreatureCatalogue(campaignId:string){
 const [creatures,setCreatures]=useState<CompendiumCreature[]>([])
 const [error,setError]=useState("")
 const [loading,setLoading]=useState(true)
 useEffect(()=>{
  let active=true
  void getCreationSnapshot(campaignId).then(snapshot=>{
   if(active)setCreatures(snapshot.data.creatureCompendium)
  }).catch(()=>{
   if(active)setError("Não foi possível consultar o compêndio publicado.")
  }).finally(()=>{
   if(active)setLoading(false)
  })
  return ()=>{active=false}
 },[campaignId])
 return {creatures,error,loading}
}
