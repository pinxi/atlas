import http from 'k6/http'
import { check } from 'k6'

export const options = {
  iterations: 5,
  thresholds: {
    checks: ['rate==1'],
    ...Object.fromEntries(['catalog', 'impact', 'build'].map(name =>
      ['http_req_duration{name:' + name + '}', ['p(95)<' + (__ENV.BUDGET_MS || 1500)]]))
  }
}

export default function () {
  for (const [name, path, key] of [
    ['catalog', 'entities', null], ['impact', 'decisions/2', 'impact'], ['build', 'work', 'tasks']
  ]) {
    const response = http.get('http://api:8000/api/' + path, {tags: {name}})
    check(response, {[name]: r => r.status === 200 && (key ? r.json(key) != null : r.json().length > 0)})
  }
}
