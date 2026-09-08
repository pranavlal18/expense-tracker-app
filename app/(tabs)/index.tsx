import { useMemo, useState } from 'react';
import { View, Text, FlatList } from 'react-native';
import { useExpenses } from '../../context/ExpensesContext';
import { getMonthlyTotal } from '../../lib/expenses';
import { formatINR } from '../../lib/currency';
import { ExpenseItem } from '../../components/ExpenseItem';
import { MonthPicker, toMonthKey } from '../../components/MonthPicker';
import { EmptyState } from '../../components/EmptyState';
export default function Expenses(){
  const { expenses } = useExpenses();
  const [month,setMonth]=useState(()=>toMonthKey(new Date()));
  const list = useMemo(()=>expenses.filter(e=>e.date.startsWith(month)).sort((a,b)=>b.date.localeCompare(a.date)),[expenses,month]);
  const total = getMonthlyTotal(expenses,month);
  return <View style={{flex:1,backgroundColor:'#F2F4F7'}}>
    <View style={{backgroundColor:'#10B8A0',padding:16}}><Text style={{color:'#fff',fontSize:14}}>{month}</Text><Text style={{color:'#fff',fontSize:22,fontWeight:'800'}}>{formatINR(total)}</Text></View>
    <MonthPicker value={month} onChange={setMonth} />
    {list.length===0?<EmptyState title="No expenses this month" cta="Tap Add to create bill item" />:<FlatList data={list} keyExtractor={e=>e.id} renderItem={({item})=><ExpenseItem {...item} />} />}
  </View>;
}
