import { View, Text, Pressable } from 'react-native';
import { Link } from 'expo-router';
import { formatINR } from '../lib/currency';
export function ExpenseItem({ id, amount, category, date, note }: { id:string; amount:number; category:string; date:string; note?:string }) {
  return (
    <Link href={`/edit/${id}`} asChild>
      <Pressable style={{ backgroundColor:'#fff', padding:12, borderBottomWidth:1, borderColor:'#E5E7EB', flexDirection:'row', justifyContent:'space-between' }}>
        <View><Text style={{fontWeight:'600'}}>{note||category}</Text><Text style={{color:'#6B7280',fontSize:12}}>{category} • {date.slice(0,10)}</Text></View>
        <Text style={{fontWeight:'700', fontVariant:['tabular-nums']}}>{formatINR(amount)}</Text>
      </Pressable>
    </Link>
  );
}
