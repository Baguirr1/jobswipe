import { Check, ChevronDown, House, X } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';

import { STATE_OPTIONS, stateName } from '@/lib/costOfLiving';

/**
 * "Where you live" row with a sheet listing every state. Picking one lets the
 * Saved tab compare each job's pay with what it would buy at home.
 */
export function HomeStatePicker({
  value,
  saving = false,
  hint,
  onChange,
}: {
  value: string | null;
  saving?: boolean;
  /** Second line under "Where you live"; defaults to Saved-tab wording. */
  hint?: string;
  onChange: (state: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const pick = (state: string | null) => {
    setOpen(false);
    if (state !== value) onChange(state);
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel={
          value ? `Where you live: ${stateName(value)}. Change` : 'Set where you live to compare pay with home prices'
        }
        className="min-h-14 flex-row items-center rounded-3xl border border-purple-100 bg-white px-5 py-3"
      >
        <House size={20} color="#6C47FF" />
        <View className="ml-3 flex-1">
          <Text className="text-base font-bold text-gray-900">Where you live</Text>
          <Text className="text-xs text-gray-500" numberOfLines={1}>
            {hint ?? (value ? 'Pay below is compared with prices there' : 'Set it to see what each job’s pay buys at home')}
          </Text>
        </View>
        <Text className={`mr-1 text-sm font-semibold ${value ? 'text-gray-900' : 'text-brand'}`}>
          {saving ? 'Saving…' : value ? stateName(value) : 'Set state'}
        </Text>
        <ChevronDown size={16} color="#9CA3AF" />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable className="flex-1 bg-black/40" onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View className="h-[75%] w-full max-w-lg self-center rounded-t-3xl bg-white">
          <View className="flex-row items-center border-b border-gray-100 px-6 pb-3 pt-5">
            <View className="flex-1">
              <Text accessibilityRole="header" className="text-xl font-extrabold text-gray-900">Where do you live?</Text>
              <Text className="mt-0.5 text-xs text-gray-500">Only you can see this.</Text>
            </View>
            <Pressable
              onPress={() => setOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close"
              className="h-11 w-11 items-center justify-center rounded-full bg-gray-100"
            >
              <X size={18} color="#374151" />
            </Pressable>
          </View>
          <FlatList
            data={STATE_OPTIONS}
            keyExtractor={(s) => s.code}
            initialNumToRender={20}
            contentContainerClassName="px-3 py-2"
            ListHeaderComponent={
              value ? (
                <Pressable
                  onPress={() => pick(null)}
                  accessibilityRole="button"
                  className="min-h-12 justify-center rounded-xl px-3"
                >
                  <Text className="text-sm font-semibold text-red-700">Clear (compare with the US average)</Text>
                </Pressable>
              ) : undefined
            }
            renderItem={({ item }) => {
              const selected = item.code === value;
              return (
                <Pressable
                  onPress={() => pick(item.code)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  className={`min-h-12 flex-row items-center rounded-xl px-3 ${selected ? 'bg-brand-light' : 'active:bg-gray-50'}`}
                >
                  <Text className={`flex-1 text-base ${selected ? 'font-bold text-brand-dark' : 'text-gray-900'}`}>
                    {item.name}
                  </Text>
                  <Text className="mr-2 text-xs text-gray-400">{item.code}</Text>
                  {selected ? <Check size={18} color="#6C47FF" /> : <View style={{ width: 18 }} />}
                </Pressable>
              );
            }}
          />
        </View>
      </Modal>
    </>
  );
}
