import { useMemo, useState } from 'react';
import { ScrollView, Text, View, Pressable } from 'react-native';
import { useExpenses } from '../../context/ExpensesContext';
import { groupByCategory } from '../../lib/expenses';
import { toTodayLocalKey } from '../../lib/month';
import { filterByPeriod, type Period } from '../../lib/period';
import { formatINR } from '../../lib/currency';
import { ExpenseItem } from '../../components/ExpenseItem';
import { MonthPicker, toMonthKey } from '../../components/MonthPicker';
import { EmptyState } from '../../components/EmptyState';
import { useKit } from '@/context/ThemeContext';
import { KitCard } from '@/components/kit/KitCard';
import { greetingForHour } from '../../lib/greeting';

export default function Expenses(){
  const { tokens: t } = useKit();
  const { expenses, loans } = useExpenses();
  const [month,setMonth]=useState(()=>toMonthKey(new Date()));
  const [period,setPeriod]=useState<Period>('Monthly');
  const todayKey = toTodayLocalKey();
  const list = useMemo(()=>filterByPeriod(expenses,period,todayKey,month),[expenses,period,todayKey,month]);
  const total = useMemo(()=>list.reduce((s,e)=>s+e.amount,0),[list]);
  const byCategory = useMemo(()=>groupByCategory(list),[list]);
  const topCategory = Object.entries(byCategory).sort((a,b)=>b[1]-a[1])[0];
  const pending = loans.filter(l=>l.status==='pending');
  const toGet = pending.filter(l=>l.type==='lent').reduce((s,l)=>s+l.amount,0);
  const toPay = pending.filter(l=>l.type==='borrowed').reduce((s,l)=>s+l.amount,0);
  return <ScrollView style={{flex:1,backgroundColor:t.ground}}>
    <View style={{backgroundColor:t.green,paddingHorizontal:20,paddingTop:18,paddingBottom:34}}>
      <Text style={{color:t.white,fontSize:18,fontWeight:'700'}}>Hi, Welcome Back</Text>
      <Text style={{color:t.white,fontSize:12,opacity:0.9}}>{greetingForHour(new Date().getHours())}</Text>
      <Text style={{color:t.white,fontSize:12,marginTop:16,opacity:0.9}}>{month}</Text>
      <Text style={{color:t.white,fontSize:28,fontWeight:'800'}}>{formatINR(total)}</Text>
      <Text style={{color:t.white,fontSize:11,opacity:0.9}}>Total spent {period.toLowerCase()}</Text>
    </View>
    <View style={{backgroundColor:t.ground,borderTopLeftRadius:32,borderTopRightRadius:32,marginTop:-18,paddingTop:18,paddingHorizontal:16,paddingBottom:24}}>
      <View style={{flexDirection:'row',gap:12}}>
        <KitCard style={{flex:1}}>
          <Text style={{fontSize:12,color:t.sub}}>By category</Text>
          <Text style={{fontSize:14,fontWeight:'700',color:t.blue,marginTop:6}}>{topCategory ? `${topCategory[0]} ${formatINR(topCategory[1])}` : 'No spending yet'}</Text>
          <Text style={{fontSize:11,color:t.sub,marginTop:4}}>{topCategory ? 'Top category' : 'Add an expense to begin'}</Text>
        </KitCard>
        <KitCard style={{flex:1}}>
          <Text style={{fontSize:12,color:t.sub}}>Dues</Text>
          <Text style={{fontSize:14,fontWeight:'700',color:t.blue,marginTop:6}}>To get {formatINR(toGet)}</Text>
          <Text style={{fontSize:11,color:t.ink,marginTop:4}}>To pay {formatINR(toPay)}</Text>
        </KitCard>
      </View>
      <View style={{flexDirection:'row',backgroundColor:t.field,borderRadius:22,padding:4,marginTop:16}}>
        {(['Daily','Weekly','Monthly'] as const).map(p=>(
          <Pressable key={p} onPress={()=>setPeriod(p)} style={{flex:1,borderRadius:18,paddingVertical:8,backgroundColor:period===p?t.green:'transparent'}}>
            <Text style={{textAlign:'center',fontSize:13,color:period===p?t.white:t.sub,fontWeight:period===p?'700':'400'}}>{p}</Text>
          </Pressable>
        ))}
      </View>
      <MonthPicker value={month} onChange={setMonth} />
      <Text style={{fontSize:14,fontWeight:'700',color:t.ink,marginBottom:8}}>{month}</Text>
      {list.length===0?<EmptyState title={`No expenses ${period.toLowerCase()}`} cta="Tap Add to create bill item" />:<View style={{backgroundColor:t.white,borderRadius:16,overflow:'hidden'}}>{list.map(item=><ExpenseItem key={item.id} {...item} />)}</View>}
    </View>
  </ScrollView>;
}
