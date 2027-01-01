import React from 'react';
import { registerRootComponent } from 'expo';
import { Button, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SubscriptionScreen } from './src/screens/subscription/SubscriptionScreen';
import { resetScenario } from './fixture';

function TrialDevice() {
  const [verified, setVerified] = React.useState('');
  const [scenario, setScenario] = React.useState('');
  const client = React.useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    [scenario]
  );
  function select(name) {
    resetScenario(name, setVerified);
    setVerified('');
    setScenario(name);
  }
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: 'white' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly' }}>
          {['Landlord', 'Abandon', 'Founder'].map((name) => (
            <Button key={name} title={name} onPress={() => select(name)} />
          ))}
        </View>
        <Text style={{ color: 'black', textAlign: 'center' }}>
          {verified || 'Offline trial test'}
        </Text>
        {scenario ? (
          <QueryClientProvider key={scenario} client={client}>
            <SubscriptionScreen />
          </QueryClientProvider>
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

registerRootComponent(TrialDevice);
