import { View, Text, Pressable } from 'react-native';
import { Link } from 'expo-router';
import { formatINR } from '../lib/currency';
import { Kit } from '@/constants/KitTheme';

const marks: Record<string, string> = {
  Food: 'F', Transport: 'T', Shopping: 'S', Bills: 'B', Health: 'H',
  'Loan Repayment': 'L', Other: 'O', Groceries: 'G', Rent: 'R',
};

export function ExpenseItem({ id, amount, category, date, note }: { id:string; amount:number; category:string; date:string; note?:string }) {
  return (
    <Link href={`/edit/${id}`} asChild>
      <Pressable style={{ flexDirection:'row', alignItems:'center', paddingHorizontal:12, paddingVertical:12, borderBottomWidth:1, borderColor:Kit.rule }}>
        <View style={{ width:44, height:44, borderRadius:12, backgroundColor:Kit.blue, alignItems:'center', justifyContent:'center' }}>
          <Text style={{ color:Kit.white, fontSize:15, fontWeight:'700' }}>{marks[category] ?? category.slice(0,1).toUpperCase()}</Text>
        </View>
        <View style={{ flex:1, marginLeft:12 }}>
          <Text style={{ fontWeight:'600', color:Kit.ink }}>{note||category}</Text>
          <Text style={{color:Kit.sub,fontSize:12,marginTop:2}}>{date.slice(0,10)} · {category}</Text>
        </View>
        <Text style={{fontWeight:'700', color:Kit.blue, fontVariant:['tabular-nums']}}>-{formatINR(amount)}</Text>
      </Pressable>
    </Link>
  );
}
