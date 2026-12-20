import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { CustomTabBar } from '../components/CustomTabBar';
let mockRole = 'homeowner';
jest.mock('../../design-system/theme', () => ({
  useTheme: () => ({ colorScheme: 'light' }),
}));
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: mockRole } }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@expo/vector-icons/Ionicons', () => 'Icon');

it.each([0, 1])(
  'Jobs tab pops its existing stack from tab index %s',
  (index) => {
    const dispatch = jest.fn();
    const navigate = jest.fn();
    const props = {
      state: {
        index,
        routes: [
          { key: 'home', name: 'HomeTab' },
          {
            key: 'jobs',
            name: 'JobsTab',
            state: {
              key: 'jobs-stack',
              index: 1,
              routes: [
                { name: 'JobsList', key: 'list' },
                { name: 'JobDetails', key: 'detail' },
              ],
            },
          },
        ],
      },
      descriptors: {
        home: { options: {} },
        jobs: { options: { tabBarAccessibilityLabel: 'Jobs tab' } },
      },
      navigation: {
        emit: () => ({ defaultPrevented: false }),
        dispatch,
        navigate,
      },
    } as unknown as BottomTabBarProps;
    const screen = render(<CustomTabBar {...props} />);
    const bar = screen.getByTestId('primary-tab-bar');
    expect(Object.assign({}, ...bar.props.style).backgroundColor).toBe('#FFFFFF');
    fireEvent.press(screen.getByLabelText('Jobs tab'));
    expect(dispatch).toHaveBeenCalledWith({
      type: 'POP_TO',
      payload: { name: 'JobsList', params: undefined, merge: undefined },
      target: 'jobs-stack',
    });
    if (index === 0) expect(navigate).toHaveBeenCalledWith('JobsTab');
    else expect(navigate).not.toHaveBeenCalled();
  }
);

it.each(['homeowner', 'contractor'])(
  'exposes the %s action and respects prevented presses',
  (role) => {
    mockRole = role;
    const emit = jest.fn(() => ({ defaultPrevented: true }));
    const navigate = jest.fn();
    const props = {
      state: {
        index: 0,
        routes: [
          { key: 'messages', name: 'MessagingTab' },
          { key: 'action', name: 'AddTab' },
        ],
      },
      descriptors: {
        messages: {
          options: {
            tabBarAccessibilityLabel: 'Messages tab',
            tabBarBadge: 142,
          },
        },
        action: { options: {} },
      },
      navigation: { emit, navigate },
    } as unknown as BottomTabBarProps;
    const screen = render(<CustomTabBar {...props} />);
    expect(screen.getByText('99+')).toBeTruthy();
    expect(
      screen.getByLabelText('Messages tab').props.accessibilityValue
    ).toEqual({ text: '142 unread' });
    fireEvent.press(
      screen.getByLabelText(role === 'contractor' ? 'Find jobs' : 'Post a job')
    );
    expect(emit).toHaveBeenCalledWith({
      type: 'tabPress',
      target: 'action',
      canPreventDefault: true,
    });
    expect(navigate).not.toHaveBeenCalled();
  }
);
