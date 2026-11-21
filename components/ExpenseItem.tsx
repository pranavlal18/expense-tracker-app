import { View, Text, Pressable } from 'react-native';
import { Link } from 'expo-router';
import { formatINR } from '../lib/currency';
import { useKit } from '@/context/ThemeContext';
import { CategoryIcon } from './CategoryIcon';

export function ExpenseItem({ id, amount, category, date, note }: { id:string; amount:number; category:string; date:string; note?:string }) {
  const { tokens: t } = useKit();
  return (
    <Link href={`/edit/${id}`} asChild>
      <Pressable style={{ flexDirection:'row', alignItems:'center', paddingHorizontal:12, paddingVertical:12, borderBottomWidth:1, borderColor:t.rule }}>
        <View style={{ width:44, height:44, borderRadius:12, backgroundColor:t.field, alignItems:'center', justifyContent:'center' }}>
          <CategoryIcon category={category} size={22} />
        </View>
        <View style={{ flex:1, marginLeft:12 }}>
          <Text style={{ fontWeight:'600', color:t.text }}>{note||category}</Text>
          <Text style={{color:t.sub,fontSize:12,marginTop:2}}>{date.slice(0,10)} · {category}</Text>
        </View>
        <Text style={{fontWeight:'700', color:t.danger, fontVariant:['tabular-nums']}}>-{formatINR(amount)}</Text>
      </Pressable>
    </Link>
  );
}
