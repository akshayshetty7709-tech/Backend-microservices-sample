// Multi-service pipeline: test -> quality gate -> build 3 images -> push -> deploy dev -> approve -> deploy prod
// Stack: gateway (nginx) + employee-service + attendance-service + PostgreSQL + Redis
// Jenkins job type: "Pipeline script from SCM" pointing at this repo (see docs/PIPELINE.md)

pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20'))
        skipDefaultCheckout(true)
    }

    // Jenkins on localhost cannot receive GitHub webhooks, so poll instead.
    // When Jenkins has a public URL, replace this with a GitHub webhook and remove pollSCM.
    triggers {
        pollSCM('H/2 * * * *')
    }

    parameters {
        booleanParam(name: 'RUN_TRIVY', defaultValue: false, description: 'Fail the build on CRITICAL image vulnerabilities (Trivy)')
        booleanParam(name: 'DEPLOY_PROD', defaultValue: true, description: 'Offer a production deploy (still needs manual approval)')
    }

    environment {
        // ---- EDIT THESE ----
        DOCKERHUB_USER    = 'CHANGE_ME_DOCKERHUB_USER'   // images: <user>/hrms-gateway, hrms-employee-service, hrms-attendance-service
        SERVER_HOST       = '3.110.178.129'
        SERVER_USER       = 'ubuntu'
        // ---- Jenkins credential IDs ----
        REGISTRY_CRED     = 'dockerhub-creds'      // Username with password (Docker Hub user + access token)
        SSH_CRED          = 'backend-sample-key'   // SSH private key for the server
        ENV_FILE_DEV_CRED = 'backend-sample'       // Secret file: .env for dev
        ENV_FILE_PROD_CRED = 'backend-sample'      // Secret file: .env for prod (use a separate file in real life)
        // ---- Fixed ----
        NODE_IMAGE        = 'node:22-alpine'
        SERVICES          = 'employee-service attendance-service gateway'   // folders under services/ that become images
        TEST_SERVICES     = 'employee-service attendance-service'           // services that have unit tests
    }

    stages {
        stage('Checkout') {
            steps {
                script {
                    def scmVars = checkout scm
                    env.GIT_SHORT = scmVars.GIT_COMMIT.take(7)
                    env.IMAGE_TAG = "${env.BUILD_NUMBER}-${env.GIT_SHORT}"
                    echo "Building ${env.DOCKERHUB_USER}/hrms-*:${env.IMAGE_TAG}"
                }
            }
        }

        stage('Test + Coverage') {
            steps {
                // Each service is tested in a throwaway Node container (no Node needed on Jenkins).
                // The workspace is mounted at the SAME path so coverage file paths match what Sonar sees.
                sh '''
                    for s in $TEST_SERVICES; do
                        echo "=== testing $s ==="
                        docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":"$PWD" -w "$PWD/services/$s" \
                            "$NODE_IMAGE" npm run test:ci
                        # lcov paths are relative to the service folder; make them relative to the repo root for Sonar
                        sed -i "s#^SF:#SF:services/$s/#" "services/$s/lcov.info"
                    done
                '''
            }
        }

        stage('SonarQube Analysis') {
            steps {
                script {
                    def scannerHome = tool 'SonarScanner'
                    withSonarQubeEnv('SonarQube') {
                        // Project settings come from sonar-project.properties
                        sh "${scannerHome}/bin/sonar-scanner -Dsonar.projectVersion=${env.IMAGE_TAG}"
                    }
                }
            }
        }

        stage('Quality Gate') {
            steps {
                // Needs a SonarQube webhook: <JENKINS_URL>/sonarqube-webhook/
                timeout(time: 5, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Build Images') {
            steps {
                sh '''
                    for s in $SERVICES; do
                        docker build \
                            --label git.commit="$GIT_SHORT" \
                            --label build.number="$BUILD_NUMBER" \
                            -t "$DOCKERHUB_USER/hrms-$s:$IMAGE_TAG" "services/$s"
                    done
                '''
            }
        }

        stage('Image Scan (Trivy)') {
            when { expression { params.RUN_TRIVY } }
            steps {
                sh '''
                    for s in $SERVICES; do
                        docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:latest \
                            image --exit-code 1 --severity CRITICAL --ignore-unfixed "$DOCKERHUB_USER/hrms-$s:$IMAGE_TAG"
                    done
                '''
            }
        }

        stage('Push Images') {
            steps {
                withCredentials([usernamePassword(credentialsId: env.REGISTRY_CRED,
                                                  usernameVariable: 'REG_USER',
                                                  passwordVariable: 'REG_PASS')]) {
                    sh '''
                        echo "$REG_PASS" | docker login -u "$REG_USER" --password-stdin
                        for s in $SERVICES; do
                            docker push "$DOCKERHUB_USER/hrms-$s:$IMAGE_TAG"
                        done
                    '''
                }
            }
        }

        stage('Deploy to Dev') {
            steps {
                script { deployTo('dev', '3000', env.ENV_FILE_DEV_CRED) }
            }
        }

        stage('Approve Production') {
            when { expression { params.DEPLOY_PROD } }
            steps {
                timeout(time: 30, unit: 'MINUTES') {
                    input message: "Deploy ${env.IMAGE_TAG} to PRODUCTION?", ok: 'Deploy to prod'
                }
            }
        }

        stage('Deploy to Prod') {
            when { expression { params.DEPLOY_PROD } }
            steps {
                script { deployTo('prod', '3001', env.ENV_FILE_PROD_CRED) }
            }
        }
    }

    post {
        success {
            echo "Released ${env.DOCKERHUB_USER}/hrms-*:${env.IMAGE_TAG}"
            // mail to: 'team@example.com', subject: "SUCCESS ${env.JOB_NAME} #${env.BUILD_NUMBER}", body: "${env.BUILD_URL}"
        }
        failure {
            echo "Build failed: ${env.BUILD_URL}"
            // mail to: 'team@example.com', subject: "FAILED ${env.JOB_NAME} #${env.BUILD_NUMBER}", body: "${env.BUILD_URL}"
        }
        always {
            sh 'docker logout || true'
            sh 'for s in $SERVICES; do docker image rm "$DOCKERHUB_USER/hrms-$s:$IMAGE_TAG" || true; done'
            deleteDir()
        }
    }
}

// Copies deploy files + env file to the server, then runs deploy.sh there
// (pull image, start, wait for /health, roll back automatically on failure).
def deployTo(String envName, String hostPort, String envCred) {
    sshagent([env.SSH_CRED]) {
        withCredentials([file(credentialsId: envCred, variable: 'ENV_FILE')]) {
            withEnv(["DEPLOY_ENV=${envName}", "HOST_PORT=${hostPort}"]) {
                sh '''
                    set -e
                    TARGET="$SERVER_USER@$SERVER_HOST"
                    DIR="/home/$SERVER_USER/hrms/$DEPLOY_ENV"
                    SSH_OPTS="-o StrictHostKeyChecking=accept-new"

                    ssh $SSH_OPTS "$TARGET" "mkdir -p $DIR/db"
                    scp $SSH_OPTS deploy.sh docker-compose.yml "$TARGET:$DIR/"
                    scp $SSH_OPTS db/init.sql "$TARGET:$DIR/db/"
                    scp $SSH_OPTS "$ENV_FILE" "$TARGET:$DIR/.env"
                    ssh $SSH_OPTS "$TARGET" "chmod 600 $DIR/.env && chmod +x $DIR/deploy.sh && \
                        cd $DIR && REGISTRY=$DOCKERHUB_USER TAG=$IMAGE_TAG HOST_PORT=$HOST_PORT ./deploy.sh $DEPLOY_ENV"
                '''
            }
        }
    }
}
