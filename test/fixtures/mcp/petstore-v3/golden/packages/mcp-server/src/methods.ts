// File generated from our OpenAPI spec by stainlex 0.0.0-test.

import type { MethodPermissions, McpMethod } from './methods-resolver';

/** Every method of the SDK, in the order the SDK declares them, those hidden from the code tool included. */
export const mcpMethods: readonly McpMethod[] = [
  {
    callName: 'client.pets.create',
    name: 'pets.create',
    httpMethod: 'post',
    httpPath: '/pet',
    isExposed: true,
  },
  {
    callName: 'client.pets.update',
    name: 'pets.update',
    httpMethod: 'put',
    httpPath: '/pet',
    isExposed: true,
  },
  {
    callName: 'client.pets.retrieve',
    name: 'pets.retrieve',
    httpMethod: 'get',
    httpPath: '/pet/{petId}',
    isExposed: true,
  },
  {
    callName: 'client.pets.delete',
    name: 'pets.delete',
    httpMethod: 'delete',
    httpPath: '/pet/{petId}',
    isExposed: true,
  },
  {
    callName: 'client.pets.updateWithForm',
    name: 'pets.updateWithForm',
    httpMethod: 'post',
    httpPath: '/pet/{petId}',
    isExposed: true,
  },
  {
    callName: 'client.pets.findByStatus',
    name: 'pets.findByStatus',
    httpMethod: 'get',
    httpPath: '/pet/findByStatus',
    isExposed: true,
  },
  {
    callName: 'client.pets.findByTags',
    name: 'pets.findByTags',
    httpMethod: 'get',
    httpPath: '/pet/findByTags',
    isExposed: true,
  },
  {
    callName: 'client.pets.uploadImage',
    name: 'pets.uploadImage',
    httpMethod: 'post',
    httpPath: '/pet/{petId}/uploadImage',
    isExposed: true,
  },
  {
    callName: 'client.store.inventory',
    name: 'store.inventory',
    httpMethod: 'get',
    httpPath: '/store/inventory',
    isExposed: true,
  },
  {
    callName: 'client.store.orders.create',
    name: 'store.orders.create',
    httpMethod: 'post',
    httpPath: '/store/order',
    isExposed: true,
  },
  {
    callName: 'client.store.orders.retrieve',
    name: 'store.orders.retrieve',
    httpMethod: 'get',
    httpPath: '/store/order/{orderId}',
    isExposed: true,
  },
  {
    callName: 'client.store.orders.delete',
    name: 'store.orders.delete',
    httpMethod: 'delete',
    httpPath: '/store/order/{orderId}',
    isExposed: true,
  },
  {
    callName: 'client.users.create',
    name: 'users.create',
    httpMethod: 'post',
    httpPath: '/user',
    isExposed: true,
  },
  {
    callName: 'client.users.createWithList',
    name: 'users.createWithList',
    httpMethod: 'post',
    httpPath: '/user/createWithList',
    isExposed: true,
  },
  {
    callName: 'client.users.retrieve',
    name: 'users.retrieve',
    httpMethod: 'get',
    httpPath: '/user/{username}',
    isExposed: true,
  },
  {
    callName: 'client.users.update',
    name: 'users.update',
    httpMethod: 'put',
    httpPath: '/user/{username}',
    isExposed: true,
  },
  {
    callName: 'client.users.delete',
    name: 'users.delete',
    httpMethod: 'delete',
    httpPath: '/user/{username}',
    isExposed: true,
  },
  {
    callName: 'client.users.login',
    name: 'users.login',
    httpMethod: 'get',
    httpPath: '/user/login',
    isExposed: true,
  },
  {
    callName: 'client.users.logout',
    name: 'users.logout',
    httpMethod: 'get',
    httpPath: '/user/logout',
    isExposed: true,
  },
];

/** What the server allows unless its flags say otherwise. */
export const configuredPermissions: MethodPermissions = {};
