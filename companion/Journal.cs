using System;
using System.Collections.Generic;
using System.Globalization;
using Management;
namespace Dargroth {
 internal static class Journal {
  internal static string Read(MainChar mc, BestHero hero){
   var inv=mc.Inventory;
   if(inv==null)return "null";
   var found=new List<string>();
   void Add(string key,bool seen)=>found.Add("\""+key+"\":"+(seen?"2":"1"));
   if(inv.Books!=null)foreach(var v in inv.Books)if(v!=null)Add("b"+v.Id,v.IsReviewed);
   if(inv.Notes!=null)foreach(var v in inv.Notes)if(v!=null)Add("n"+v.Id,v.IsReviewed);
   if(inv.Poems!=null)foreach(var v in inv.Poems)if(v!=null)Add("p"+v.SerieId+"-"+v.PoemId,v.IsReviewed);
   var supplies=new List<string>();
   void Count(string name,Func<double> get){
    try{double x=get();if(!double.IsInfinity(x)&&!double.IsNaN(x))supplies.Add("\""+name+"\":"+x.ToString("0.##",CultureInfo.InvariantCulture));}catch(Exception){}
   }
   Count("Вес",()=>inv.GetTotalWeight());
   Count("Монеты",()=>inv.GetCoinsNumber());
   Count("Отмычки",()=>inv.GetPicklocksNumber());
   Count("Бинты",()=>inv.GetTotalBandages());
   Count("Хирургические наборы · применений",()=>inv.GetSurgicalKitsUsages());
   Count("Лом · применений",()=>inv.GetCrowbarUsages());
   Count("Дни",()=>hero.Days);
   var achievements=new List<string>();
   var manager=AchievementsManager.Instance;
   if(manager!=null&&manager.AchievementList!=null)foreach(var a in manager.AchievementList)
    if(a!=null)achievements.Add("\""+(int)a.AchievementId+"\":["+a.Counter+","+a.TargetCounter+","+(a.IsCompleted?"true":"false")+"]");
   var beasts=new List<string>();
   var bestiary=Bestiary.Instance;
   if(bestiary!=null&&bestiary.BestiaryCharacters!=null)
    foreach(var v in bestiary.BestiaryCharacters)
     if(v!=null&&v.Name!=null)beasts.Add(Progress.Q(v.Name)+":["+v.KilledNumber+","+(bestiary.IsCreatureCompleted(v.Name)?"true":"false")+"]");
   string Section(bool known,List<string> rows)=>known?"{"+string.Join(",",rows)+"}":"null";
   return "{\"beasts\":"+Section(bestiary!=null&&bestiary.BestiaryCharacters!=null,beasts)+
     ",\"ach\":"+Section(manager!=null&&manager.AchievementList!=null,achievements)+
     ",\"found\":"+Section(inv.Books!=null&&inv.Notes!=null&&inv.Poems!=null,found)+
     ",\"supplies\":"+Section(true,supplies)+",\"total\":"+Progress.RunStats(hero.GetTotalStatistics())+"}";
  }
 }
}
