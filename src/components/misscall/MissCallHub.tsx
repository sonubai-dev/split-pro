import React, { useState } from 'react';
import { WebsiteView } from './WebsiteView';
import { AndroidSimulatorView } from './AndroidSimulatorView';
import { BusinessSettings, CallEvent, Customer, MessageTemplate } from './types';

const INITIAL_CALLS: CallEvent[] = [
  {
    id: 'call-sample-1',
    phoneNumber: '+91 98765 43210',
    customerName: 'Rahul Verma (New Lead)',
    timestamp: Date.now() - 1000 * 60 * 12,
    status: 'MISSED',
    whatsappStatus: 'SENT',
    suggestedMessage:
      'Thanks for calling Solita Solutions! We are currently assisting customers. What product or size are you looking for?',
    simSlot: 'SIM 1 (Jio 5G)',
  },
  {
    id: 'call-sample-2',
    phoneNumber: '+91 94321 09876',
    customerName: 'Dr. Priya Patel (VIP Lead)',
    timestamp: Date.now() - 1000 * 60 * 45,
    status: 'MISSED',
    whatsappStatus: 'SENT',
    suggestedMessage:
      'Hello from Solita Solutions! For appointment bookings or inquiries, please reply with your patient name.',
    simSlot: 'SIM 2 (Airtel 4G)',
  },
];

const INITIAL_SETTINGS: BusinessSettings = {
  businessName: 'Solita Solutions',
  businessPhone: '+91 93417 18066',
  smsDelay: 5,
  selectedSim: 'SIM 1 (Jio 5G)',
  isServiceActive: true,
};

const INITIAL_TEMPLATES: MessageTemplate[] = [
  {
    id: 'tmpl-1',
    name: 'Retail / Store',
    tag: 'Store',
    content:
      'Thanks for calling {{business_name}}! We are currently assisting in-store shoppers. What product or size are you looking for?',
    language: 'EN',
  },
  {
    id: 'tmpl-2',
    name: 'Clinic / Doctor',
    tag: 'Clinic',
    content:
      'Hello from {{business_name}}! For appointment bookings, clinic timings, or emergency inquiries, please reply with your patient name.',
    language: 'EN',
  },
  {
    id: 'tmpl-3',
    name: 'Repair / Services',
    tag: 'Services',
    content:
      'Missed your call at {{business_name}}! Please share your vehicle or appliance model and problem for quick repair assistance.',
    language: 'EN',
  },
  {
    id: 'tmpl-4',
    name: 'After-Hours / Night',
    tag: 'Closed',
    content:
      '{{business_name}} is currently closed for the day. Our team has recorded your call and will call you back first thing tomorrow morning!',
    language: 'EN',
  },
  {
    id: 'tmpl-5',
    name: 'General Follow-up',
    tag: 'General',
    content:
      'Hello! Sorry we missed your call from {{business_name}}. How can we assist you today?',
    language: 'EN',
  },
];

export const MissCallHub: React.FC = () => {
  const [subView, setSubView] = useState<'website' | 'simulator'>('website');
  const [customers] = useState<Customer[]>([]);
  const [calls, setCalls] = useState<CallEvent[]>(INITIAL_CALLS);
  const [settings] = useState<BusinessSettings>(INITIAL_SETTINGS);
  const [templates] = useState<MessageTemplate[]>(INITIAL_TEMPLATES);

  const handleCallProcessed = (
    call: CallEvent,
    _customer?: Customer | null,
    _messageContent?: string
  ) => {
    setCalls((prev) => [call, ...prev]);
  };

  if (subView === 'simulator') {
    return (
      <AndroidSimulatorView
        customers={customers}
        templates={templates}
        settings={settings}
        calls={calls}
        onCallProcessed={handleCallProcessed}
        onNavigateTab={(tab) => {
          if (tab === 'website') {
            setSubView('website');
          } else if (tab === 'admin-login') {
            window.open('https://missed-call-to-text.vercel.app/admin/login', '_blank', 'noopener,noreferrer');
          }
        }}
      />
    );
  }

  return (
    <WebsiteView
      onOpenSimulator={() => setSubView('simulator')}
      onNavigateTab={(tab) => {
        if (tab === 'simulator') setSubView('simulator');
      }}
    />
  );
};
